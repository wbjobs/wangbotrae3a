import asyncio
import logging
import uuid
import gc
import time
from collections import deque, defaultdict
from datetime import datetime
from typing import Optional, Deque, Dict, Any, List, Tuple

import zmq
import zmq.asyncio

from anomaly_detector_batch import (
    NumbaThreeSigmaDetector,
    BatchBuilder,
    AnomalyResult,
)
from config import settings
from db import async_session
from models import AlertEvent as AlertEventModel
from proto import plc_data_pb2

logger = logging.getLogger(__name__)


def _safe_decode_utf8(data: bytes) -> str:
    try:
        return data.decode("utf-8", errors="replace")
    except Exception:
        return data.decode("latin-1", errors="replace")


def _safe_proto_field(obj, field_name: str, default=None):
    try:
        val = getattr(obj, field_name, default)
        if val is None:
            return default
        if isinstance(val, str):
            _ = val.encode("utf-8")
            return val
        return val
    except (UnicodeDecodeError, UnicodeEncodeError, Exception) as e:
        logger.warning("Failed to access proto field '%s': %s", field_name, e)
        if isinstance(default, str):
            return f"<invalid_utf8_{field_name}>"
        return default


def _safe_proto_enum_name(enum_type, value: int) -> str:
    try:
        return enum_type.Name(value)
    except Exception:
        return f"UNKNOWN_{value}"


def _safe_parse_frame(payload: bytes) -> Optional[plc_data_pb2.PlcDataFrame]:
    try:
        frame = plc_data_pb2.PlcDataFrame()
        frame.ParseFromString(payload)
        _ = frame.plc_id
        _ = frame.frame_id
        return frame
    except Exception as e:
        logger.debug("Protobuf decode failed: %s", e)
        return None


def _safe_parse_heartbeat(payload: bytes) -> Optional[plc_data_pb2.HeartbeatMessage]:
    try:
        hb = plc_data_pb2.HeartbeatMessage()
        hb.ParseFromString(payload)
        _ = hb.source_node
        return hb
    except Exception as e:
        logger.debug("Heartbeat decode failed: %s", e)
        return None


class LinkHealthStatus:
    def __init__(self, node_id: str, node_type: str):
        self.node_id = node_id
        self.node_type = node_type
        self.last_seen_timestamp_ns: int = 0
        self.last_seen: Optional[datetime] = None
        self.cpu_usage_percent: float = 0.0
        self.memory_usage_mb: float = 0.0
        self.messages_forwarded: int = 0
        self.messages_dropped: int = 0
        self.uptime_ms: int = 0
        self.status: str = "unknown"
        self.last_heartbeat_id: int = 0
        self.heartbeat_count: int = 0
        self.consecutive_missed: int = 0

    def update(self, hb: plc_data_pb2.HeartbeatMessage):
        self.last_seen_timestamp_ns = hb.timestamp_ns
        self.last_seen = datetime.utcnow()
        self.cpu_usage_percent = hb.cpu_usage_percent
        self.memory_usage_mb = hb.memory_usage_mb
        self.messages_forwarded = hb.messages_forwarded
        self.messages_dropped = hb.messages_dropped
        self.uptime_ms = hb.uptime_ms
        self.status = hb.status
        self.last_heartbeat_id = hb.heartbeat_id
        self.heartbeat_count += 1
        self.consecutive_missed = 0

    def is_alive(self, max_age_ms: int) -> bool:
        if self.last_seen is None:
            return False
        age_ms = (datetime.utcnow() - self.last_seen).total_seconds() * 1000
        return age_ms < max_age_ms

    def to_dict(self, max_age_ms: int) -> Dict[str, Any]:
        return {
            "node_id": self.node_id,
            "node_type": self.node_type,
            "is_alive": self.is_alive(max_age_ms),
            "last_seen": self.last_seen.isoformat() if self.last_seen else None,
            "last_seen_timestamp_ns": self.last_seen_timestamp_ns,
            "cpu_usage_percent": self.cpu_usage_percent,
            "memory_usage_mb": self.memory_usage_mb,
            "messages_forwarded": self.messages_forwarded,
            "messages_dropped": self.messages_dropped,
            "uptime_ms": self.uptime_ms,
            "status": self.status,
            "heartbeat_count": self.heartbeat_count,
            "consecutive_missed": self.consecutive_missed,
        }


class BatchZmqSubscriber:
    def __init__(self):
        self.ctx: Optional[zmq.asyncio.Context] = None
        self.sock: Optional[zmq.asyncio.Socket] = None
        self.detector = NumbaThreeSigmaDetector(
            use_numba=settings.batch_use_numba
        )
        self.batch_builder = BatchBuilder(
            max_batch_size=settings.batch_max_size,
            max_latency_ms=settings.batch_max_latency_ms,
        )
        self._running = False
        self._task: Optional[asyncio.Task] = None
        self._monitor_task: Optional[asyncio.Task] = None
        self._heartbeat_task: Optional[asyncio.Task] = None

        self._stats: Dict[str, Any] = {
            "messages_received": 0,
            "messages_discarded": 0,
            "messages_processed": 0,
            "batches_processed": 0,
            "points_processed": 0,
            "decode_errors": 0,
            "processing_errors": 0,
            "alerts_generated": 0,
            "bytes_received": 0,
            "last_message_at": None,
            "last_batch_at": None,
            "started_at": None,
            "batch_avg_size": 0.0,
            "batch_avg_latency_ms": 0.0,
        }

        self._backlog: Deque[Tuple[str, bytes, float]] = deque(maxlen=settings.zmq_backlog_limit)
        self._high_watermark_alarm = False
        self._consecutive_errors = 0

        self._link_health: Dict[str, LinkHealthStatus] = {}
        self._heartbeat_timestamps: List[float] = []

    async def start(self):
        self.ctx = zmq.asyncio.Context(io_threads=2)

        self.sock = self.ctx.socket(zmq.SUB)

        try:
            self.sock.setsockopt(zmq.RCVHWM, settings.zmq_rcvhwm)
            self.sock.setsockopt(zmq.SNDHWM, settings.zmq_sndhwm)
            self.sock.setsockopt(zmq.LINGER, settings.zmq_linger)

            if hasattr(zmq, "TCP_KEEPALIVE"):
                self.sock.setsockopt(zmq.TCP_KEEPALIVE, settings.zmq_tcp_keepalive)
                self.sock.setsockopt(zmq.TCP_KEEPALIVE_IDLE, settings.zmq_tcp_keepalive_idle)
                self.sock.setsockopt(zmq.TCP_KEEPALIVE_INTVL, settings.zmq_tcp_keepalive_intvl)

            if hasattr(zmq, "IMMEDIATE"):
                self.sock.setsockopt(zmq.IMMEDIATE, 1)

            if hasattr(zmq, "TCP_NODELAY"):
                self.sock.setsockopt(zmq.TCP_NODELAY, 1)
        except Exception as e:
            logger.warning("Some ZMQ socket options not supported: %s", e)
            try:
                self.sock.set_hwm(settings.zmq_rcvhwm)
            except Exception:
                pass

        self.sock.connect(settings.zmq_xsub_endpoint)
        self.sock.setsockopt_string(zmq.SUBSCRIBE, settings.zmq_topic_prefix)
        self.sock.setsockopt_string(zmq.SUBSCRIBE, settings.heartbeat_topic_prefix)

        self._running = True
        self._stats["started_at"] = datetime.utcnow()
        self._task = asyncio.create_task(self._receive_loop())
        self._monitor_task = asyncio.create_task(self._monitor_loop())
        self._heartbeat_task = asyncio.create_task(self._heartbeat_monitor_loop())

        logger.info(
            "Batch ZMQ subscriber started (rcvhwm=%d, batch_size=%d, numba=%s)",
            settings.zmq_rcvhwm,
            settings.batch_max_size,
            settings.batch_use_numba,
        )

    async def stop(self):
        self._running = False

        for task in [self._task, self._monitor_task, self._heartbeat_task]:
            if task:
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass

        if self.sock:
            try:
                self.sock.setsockopt(zmq.LINGER, 0)
                self.sock.close()
            except Exception:
                pass

        if self.ctx:
            try:
                self.ctx.term()
            except Exception:
                pass

        logger.info(
            "Batch ZMQ subscriber stopped. Stats: %s",
            {k: v for k, v in self._stats.items() if k not in ("started_at", "last_message_at", "last_batch_at")}
        )

    async def _monitor_loop(self):
        while self._running:
            try:
                await asyncio.sleep(60)
                await self._monitor_checks()
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error("Monitor loop error: %s", e)
                await asyncio.sleep(5)

    async def _monitor_checks(self):
        try:
            backlog_size = len(self._backlog)

            if backlog_size > settings.zmq_backlog_limit * 0.8:
                if not self._high_watermark_alarm:
                    logger.warning(
                        "ZMQ backlog high: %d/%d",
                        backlog_size, settings.zmq_backlog_limit
                    )
                    self._high_watermark_alarm = True
                await self._purge_excess_backlog()
            else:
                self._high_watermark_alarm = False

            total_bytes = self._stats["bytes_received"]
            if total_bytes > settings.zmq_discard_threshold:
                logger.info("Auto-discard threshold reached, purging backlog")
                await self._purge_excess_backlog(force=True)
                self._stats["bytes_received"] = 0

            gc.collect()

        except Exception as e:
            logger.error("Monitor checks error: %s", e)

    async def _heartbeat_monitor_loop(self):
        check_interval = settings.heartbeat_check_interval_ms / 1000.0
        max_age = settings.heartbeat_max_age_ms

        while self._running:
            try:
                await asyncio.sleep(check_interval)

                now = datetime.utcnow()
                for node_id, status in list(self._link_health.items()):
                    if status.last_seen:
                        age_ms = (now - status.last_seen).total_seconds() * 1000
                        if age_ms > max_age:
                            status.consecutive_missed += 1
                            if status.consecutive_missed >= 3 and status.status != "dead":
                                logger.warning(
                                    "Node %s (type=%s) missed %d heartbeats, marking as dead",
                                    node_id, status.node_type, status.consecutive_missed
                                )
                                status.status = "dead"

            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error("Heartbeat monitor error: %s", e)
                await asyncio.sleep(1)

    async def _purge_excess_backlog(self, force: bool = False):
        purged = 0
        while len(self._backlog) > settings.zmq_backlog_limit // 2:
            self._backlog.popleft()
            purged += 1
        if purged > 0:
            self._stats["messages_discarded"] += purged
            logger.warning("Purged %d old messages from backlog", purged)

        if force and self.sock:
            try:
                count = 0
                while count < 1000:
                    try:
                        parts = self.sock.recv_multipart(zmq.NOBLOCK)
                        if parts:
                            count += 1
                    except zmq.Again:
                        break
                    except Exception:
                        break
                if count > 0:
                    self._stats["messages_discarded"] += count
                    logger.warning("Force purged %d messages from ZMQ socket", count)
            except Exception as e:
                logger.error("Force purge error: %s", e)

    async def _receive_loop(self):
        batch_timeout = settings.batch_max_latency_ms / 1000.0

        while self._running:
            try:
                ready = await self._wait_for_messages(batch_timeout)
                if not ready and not self._backlog:
                    if self.batch_builder.is_ready() or self.batch_builder.size() > 0:
                        await self._process_current_batch()
                    continue

                await self._drain_available_messages()

                if self.batch_builder.is_ready():
                    await self._process_current_batch()

            except asyncio.TimeoutError:
                if self.batch_builder.size() > 0:
                    await self._process_current_batch()
                continue
            except zmq.ZMQError as e:
                logger.error("ZMQ error in receive loop: %s", e)
                await asyncio.sleep(1)
                await self._try_reconnect()
            except Exception as e:
                logger.exception("Unexpected error in receive loop: %s", e)
                self._stats["processing_errors"] += 1
                self._consecutive_errors += 1
                if self._consecutive_errors >= settings.batch_max_consecutive_errors:
                    logger.error("Too many consecutive errors, reconnecting...")
                    await self._try_reconnect()
                    self._consecutive_errors = 0
                await asyncio.sleep(0.5)

    async def _wait_for_messages(self, timeout: float) -> bool:
        try:
            parts = await asyncio.wait_for(
                self.sock.recv_multipart(), timeout=timeout
            )
            if len(parts) >= 2:
                self._enqueue_message(parts)
                return True
            return False
        except asyncio.TimeoutError:
            return False

    async def _drain_available_messages(self):
        drained = 0
        while drained < settings.batch_max_size:
            try:
                parts = self.sock.recv_multipart(zmq.NOBLOCK)
                if len(parts) >= 2:
                    self._enqueue_message(parts)
                    drained += 1
                else:
                    break
            except zmq.Again:
                break
            except Exception as e:
                logger.debug("Drain error: %s", e)
                break

        if drained > 0:
            logger.debug("Drained %d additional messages", drained)

    def _enqueue_message(self, parts):
        self._stats["messages_received"] += 1
        self._stats["bytes_received"] += sum(len(p) for p in parts)
        self._stats["last_message_at"] = datetime.utcnow()

        topic = _safe_decode_utf8(parts[0])
        payload = parts[1]

        if len(self._backlog) >= settings.zmq_backlog_limit:
            self._backlog.popleft()
            self._stats["messages_discarded"] += 1

        self._backlog.append((topic, payload, time.monotonic() * 1000.0))

    async def _process_backlog(self):
        while self._backlog:
            topic, payload, received_at = self._backlog[0]
            try:
                await self._process_single_message(topic, payload)
                self._backlog.popleft()
            except Exception as e:
                logger.exception("Error processing message from backlog: %s", e)
                self._stats["processing_errors"] += 1
                self._backlog.popleft()
                continue

    async def _process_single_message(self, topic: str, payload: bytes):
        try:
            if topic.startswith(settings.heartbeat_topic_prefix):
                await self._process_heartbeat(topic, payload)
                return

            frame = _safe_parse_frame(payload)
            if frame is None:
                self._stats["decode_errors"] += 1
                return

            try:
                frame_plc_id = _safe_proto_field(frame, "plc_id", "unknown_plc")
            except Exception:
                frame_plc_id = "unknown_plc"

            try:
                data_points = list(frame.data_points)
            except Exception as e:
                logger.debug("Failed to iterate data_points: %s", e)
                return

            for dp in data_points:
                try:
                    numeric_val = self._extract_numeric_safe(dp)
                    if numeric_val is None:
                        continue

                    dp_plc_id = _safe_proto_field(dp, "plc_id", frame_plc_id)
                    dp_tag_name = _safe_proto_field(dp, "tag_name", "unknown_tag")
                    dp_timestamp = getattr(dp, "timestamp_ns", 0)

                    key = f"{dp_plc_id}/{dp_tag_name}"

                    self.batch_builder.add(
                        key=key,
                        value=numeric_val,
                        timestamp_ns=dp_timestamp,
                        plc_id=dp_plc_id,
                        tag_name=dp_tag_name,
                    )

                except UnicodeDecodeError as e:
                    self._stats["decode_errors"] += 1
                    continue
                except Exception as e:
                    self._stats["processing_errors"] += 1
                    continue

        except Exception as e:
            self._stats["decode_errors"] += 1
            return

    async def _process_heartbeat(self, topic: str, payload: bytes):
        try:
            hb = _safe_parse_heartbeat(payload)
            if hb is None:
                return

            node_id = _safe_proto_field(hb, "source_node", "unknown")
            node_type = _safe_proto_field(hb, "node_type", "unknown")

            if node_id not in self._link_health:
                self._link_health[node_id] = LinkHealthStatus(node_id, node_type)
                logger.info("New node registered: %s (type=%s)", node_id, node_type)

            self._link_health[node_id].update(hb)
            self._heartbeat_timestamps.append(time.monotonic())

            if len(self._heartbeat_timestamps) > 100:
                self._heartbeat_timestamps = self._heartbeat_timestamps[-100:]

            logger.debug(
                "Heartbeat from %s: cpu=%.1f%%, mem=%.1fMB, status=%s",
                node_id, hb.cpu_usage_percent, hb.memory_usage_mb, hb.status
            )

        except Exception as e:
            logger.warning("Error processing heartbeat: %s", e)

    async def _process_current_batch(self):
        if self.batch_builder.size() == 0:
            return

        batch_start = time.monotonic()
        batch_size = self.batch_builder.size()
        key_count = self.batch_builder.key_count()

        try:
            batch_data = self.batch_builder.build()

            self.detector.update_buffers_from_batch(batch_data)

            anomalies = self.detector.detect_batch(batch_data)

            await self._persist_alerts_batch(anomalies, batch_data)

            self._stats["batches_processed"] += 1
            self._stats["points_processed"] += batch_size
            self._stats["alerts_generated"] += len(anomalies)
            self._stats["last_batch_at"] = datetime.utcnow()

            elapsed_ms = (time.monotonic() - batch_start) * 1000.0

            total_batches = self._stats["batches_processed"]
            self._stats["batch_avg_size"] = (
                (self._stats["batch_avg_size"] * (total_batches - 1) + batch_size) / total_batches
            )
            self._stats["batch_avg_latency_ms"] = (
                (self._stats["batch_avg_latency_ms"] * (total_batches - 1) + elapsed_ms) / total_batches
            )

            throughput = batch_size / max(elapsed_ms / 1000.0, 0.001)

            if total_batches % 100 == 0:
                logger.info(
                    "Batch #%d: %d points, %d keys, %d anomalies, %.1fms, %.1f points/sec",
                    total_batches, batch_size, key_count, len(anomalies),
                    elapsed_ms, throughput
                )

        except Exception as e:
            logger.exception("Error processing batch: %s", e)
            self._stats["processing_errors"] += 1
        finally:
            self.batch_builder.clear()

    async def _persist_alerts_batch(
        self,
        anomalies: List[AnomalyResult],
        batch_data
    ):
        if not anomalies:
            return

        try:
            async with async_session() as session:
                alerts = []
                for anomaly in anomalies:
                    key_id = anomaly.key_id
                    plc_id = batch_data.plc_ids[key_id] if key_id < len(batch_data.plc_ids) else "unknown"
                    tag_name = batch_data.tag_names[key_id] if key_id < len(batch_data.tag_names) else "unknown"

                    alert = AlertEventModel(
                        alert_id=str(uuid.uuid4()),
                        plc_id=plc_id,
                        tag_name=tag_name,
                        data_type="FLOAT64",
                        observed_value=anomaly.observed_value,
                        mean=anomaly.mean,
                        stddev=anomaly.stddev,
                        sigma_level=anomaly.sigma_level,
                        window_size=anomaly.window_size,
                        event_timestamp_ns=anomaly.timestamp_ns,
                        severity=anomaly.severity,
                    )
                    alerts.append(alert)

                session.add_all(alerts)
                await session.commit()

        except Exception as e:
            logger.error("Failed to persist alerts batch: %s", e)

    def _extract_numeric_safe(self, dp) -> Optional[float]:
        try:
            value_field = dp.WhichOneof("value")
            if value_field == "bool_val":
                return 1.0 if bool(getattr(dp, "bool_val", False)) else 0.0
            elif value_field == "int_val":
                return float(int(getattr(dp, "int_val", 0)))
            elif value_field == "uint_val":
                return float(int(getattr(dp, "uint_val", 0)))
            elif value_field == "float_val":
                return float(getattr(dp, "float_val", 0.0))
            elif value_field == "double_val":
                return float(getattr(dp, "double_val", 0.0))
            return None
        except Exception as e:
            logger.debug("Failed to extract numeric value: %s", e)
            return None

    async def _try_reconnect(self):
        logger.info("Attempting ZMQ reconnect...")
        try:
            if self.sock:
                self.sock.close()
            self.sock = self.ctx.socket(zmq.SUB)
            self.sock.setsockopt(zmq.RCVHWM, settings.zmq_rcvhwm)
            self.sock.setsockopt(zmq.SNDHWM, settings.zmq_sndhwm)
            self.sock.setsockopt(zmq.LINGER, settings.zmq_linger)
            self.sock.connect(settings.zmq_xsub_endpoint)
            self.sock.setsockopt_string(zmq.SUBSCRIBE, settings.zmq_topic_prefix)
            self.sock.setsockopt_string(zmq.SUBSCRIBE, settings.heartbeat_topic_prefix)
            logger.info("ZMQ reconnect successful")
        except Exception as e:
            logger.error("ZMQ reconnect failed: %s", e)
            await asyncio.sleep(5)

    def get_detector(self) -> NumbaThreeSigmaDetector:
        return self.detector

    def get_stats(self) -> Dict[str, Any]:
        stats = dict(self._stats)
        stats["backlog_size"] = len(self._backlog)
        stats["current_batch_size"] = self.batch_builder.size()
        stats["current_batch_keys"] = self.batch_builder.key_count()
        stats["running"] = self._running
        stats["high_watermark_alarm"] = self._high_watermark_alarm
        stats["consecutive_errors"] = self._consecutive_errors
        stats["numba_enabled"] = self.detector.use_numba

        if stats["last_message_at"] and isinstance(stats["last_message_at"], datetime):
            stats["seconds_since_last_message"] = (
                datetime.utcnow() - stats["last_message_at"]
            ).total_seconds()
        if stats["last_batch_at"] and isinstance(stats["last_batch_at"], datetime):
            stats["seconds_since_last_batch"] = (
                datetime.utcnow() - stats["last_batch_at"]
            ).total_seconds()
        if stats["started_at"] and isinstance(stats["started_at"], datetime):
            stats["uptime_seconds"] = (
                datetime.utcnow() - stats["started_at"]
            ).total_seconds()

        return stats

    def get_link_health(self) -> Dict[str, Any]:
        max_age = settings.heartbeat_max_age_ms
        result = {}
        for node_id, status in self._link_health.items():
            result[node_id] = status.to_dict(max_age)

        alive_count = sum(1 for s in self._link_health.values() if s.is_alive(max_age))
        dead_count = len(self._link_health) - alive_count

        return {
            "nodes": result,
            "total_nodes": len(self._link_health),
            "alive_nodes": alive_count,
            "dead_nodes": dead_count,
            "max_age_ms": max_age,
        }

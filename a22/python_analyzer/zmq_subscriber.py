import asyncio
import logging
import uuid
import gc
import tracemalloc
from collections import deque
from datetime import datetime, timedelta
from typing import Optional, Deque, Dict, Any

import zmq
import zmq.asyncio

from anomaly_detector import ThreeSigmaDetector, AnomalyResult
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
        logger.warning("Protobuf decode failed: %s", e)
        return None


class ZmqSubscriber:
    def __init__(self):
        self.ctx: Optional[zmq.asyncio.Context] = None
        self.sock: Optional[zmq.asyncio.Socket] = None
        self.detector = ThreeSigmaDetector()
        self._running = False
        self._task: Optional[asyncio.Task] = None
        self._monitor_task: Optional[asyncio.Task] = None

        self._stats: Dict[str, Any] = {
            "messages_received": 0,
            "messages_discarded": 0,
            "decode_errors": 0,
            "processing_errors": 0,
            "alerts_generated": 0,
            "bytes_received": 0,
            "last_message_at": None,
            "started_at": None,
        }

        self._backlog: Deque[tuple] = deque(maxlen=settings.zmq_backlog_limit)
        self._high_watermark_alarm = False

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

        self._running = True
        self._stats["started_at"] = datetime.utcnow()
        self._task = asyncio.create_task(self._receive_loop())
        self._monitor_task = asyncio.create_task(self._monitor_loop())

        logger.info(
            "ZMQ subscriber connected to %s (rcvhwm=%d, sndhwm=%d)",
            settings.zmq_xsub_endpoint,
            settings.zmq_rcvhwm,
            settings.zmq_sndhwm,
        )

    async def stop(self):
        self._running = False

        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass

        if self._monitor_task:
            self._monitor_task.cancel()
            try:
                await self._monitor_task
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
            "ZMQ subscriber stopped. Stats: %s",
            {k: v for k, v in self._stats.items() if k != "started_at"}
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
            rcvmore = False
            fd_events = 0

            try:
                rcvmore = self.sock.getsockopt(zmq.RCVMORE) if self.sock else False
            except Exception:
                pass

            try:
                fd_events = self.sock.getsockopt(zmq.EVENTS) if self.sock else 0
            except Exception:
                pass

            if backlog_size > settings.zmq_backlog_limit * 0.8:
                if not self._high_watermark_alarm:
                    logger.warning(
                        "ZMQ backlog high: %d/%d messages. RCVMORE=%s, EVENTS=%d",
                        backlog_size, settings.zmq_backlog_limit, rcvmore, fd_events
                    )
                    self._high_watermark_alarm = True
                await self._purge_excess_backlog()
            else:
                self._high_watermark_alarm = False

            total_bytes = self._stats["bytes_received"]
            if total_bytes > settings.zmq_discard_threshold:
                logger.info("Auto-discard threshold reached, purging backlog")
                await self._purge_excess_backlog(force=True)

            gc.collect()

        except Exception as e:
            logger.error("Monitor checks error: %s", e)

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
        while self._running:
            try:
                parts = await asyncio.wait_for(
                    self.sock.recv_multipart(), timeout=1.0
                )

                if len(parts) < 2:
                    logger.debug("Received message with < 2 parts, skipping")
                    continue

                self._stats["messages_received"] += 1
                self._stats["bytes_received"] += sum(len(p) for p in parts)
                self._stats["last_message_at"] = datetime.utcnow()

                topic = _safe_decode_utf8(parts[0])
                payload = parts[1]

                if len(self._backlog) >= settings.zmq_backlog_limit:
                    self._backlog.popleft()
                    self._stats["messages_discarded"] += 1

                self._backlog.append((topic, payload, datetime.utcnow()))

                await self._process_backlog()

            except asyncio.TimeoutError:
                if self._backlog:
                    await self._process_backlog()
                continue
            except zmq.ZMQError as e:
                logger.error("ZMQ error in receive loop: %s", e)
                await asyncio.sleep(1)
                await self._try_reconnect()
            except Exception as e:
                logger.exception("Unexpected error in receive loop: %s", e)
                self._stats["processing_errors"] += 1
                await asyncio.sleep(0.5)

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
            logger.info("ZMQ reconnect successful")
        except Exception as e:
            logger.error("ZMQ reconnect failed: %s", e)
            await asyncio.sleep(5)

    async def _process_backlog(self):
        while self._backlog:
            topic, payload, received_at = self._backlog[0]
            try:
                await self._process_message(topic, payload)
                self._backlog.popleft()
            except Exception as e:
                logger.exception("Error processing message from backlog: %s", e)
                self._stats["processing_errors"] += 1
                self._backlog.popleft()
                continue

    async def _process_message(self, topic: str, payload: bytes):
        try:
            frame = _safe_parse_frame(payload)
            if frame is None:
                self._stats["decode_errors"] += 1
                return
        except Exception as e:
            self._stats["decode_errors"] += 1
            logger.warning("Failed to parse Protobuf from topic %s: %s", topic, e)
            return

        try:
            frame_plc_id = _safe_proto_field(frame, "plc_id", "unknown_plc")
        except Exception:
            frame_plc_id = "unknown_plc"

        try:
            data_points = list(frame.data_points)
        except Exception as e:
            logger.warning("Failed to iterate data_points: %s", e)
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
                result = self.detector.check(key, numeric_val)

                if result and result.is_anomaly:
                    await self._persist_alert_safe(dp, dp_plc_id, dp_tag_name, result)

            except UnicodeDecodeError as e:
                self._stats["decode_errors"] += 1
                logger.warning("Unicode decode error in data point: %s", e)
                continue
            except Exception as e:
                self._stats["processing_errors"] += 1
                logger.exception("Error processing data point: %s", e)
                continue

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

    async def _persist_alert_safe(self, dp, plc_id: str, tag_name: str, result: AnomalyResult):
        alert_id = str(uuid.uuid4())
        try:
            data_type_val = getattr(dp, "data_type", 0)
            data_type_name = _safe_proto_enum_name(plc_data_pb2.DataType, data_type_val)
            timestamp_ns = getattr(dp, "timestamp_ns", 0)

            async with async_session() as session:
                alert = AlertEventModel(
                    alert_id=alert_id,
                    plc_id=plc_id,
                    tag_name=tag_name,
                    data_type=data_type_name,
                    observed_value=result.observed_value,
                    mean=result.mean,
                    stddev=result.stddev,
                    sigma_level=result.sigma_level,
                    window_size=result.window_size,
                    event_timestamp_ns=timestamp_ns,
                    severity=result.severity,
                )
                session.add(alert)
                await session.commit()

            self._stats["alerts_generated"] += 1
            logger.info(
                "Alert persisted: %s %s sigma=%.2f severity=%s",
                plc_id, tag_name,
                result.sigma_level, result.severity,
            )
        except Exception as e:
            logger.error("Failed to persist alert: %s", e)

    def get_detector(self) -> ThreeSigmaDetector:
        return self.detector

    def get_stats(self) -> Dict[str, Any]:
        stats = dict(self._stats)
        stats["backlog_size"] = len(self._backlog)
        stats["running"] = self._running
        stats["high_watermark_alarm"] = self._high_watermark_alarm
        if stats["last_message_at"] and isinstance(stats["last_message_at"], datetime):
            stats["seconds_since_last_message"] = (
                datetime.utcnow() - stats["last_message_at"]
            ).total_seconds()
        if stats["started_at"] and isinstance(stats["started_at"], datetime):
            stats["uptime_seconds"] = (
                datetime.utcnow() - stats["started_at"]
            ).total_seconds()
        return stats

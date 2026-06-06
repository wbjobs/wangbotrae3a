import os
import sys

_proto_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "proto")
_proto_file = os.path.join(_proto_dir, "plc_data.proto")
_generated_marker = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_generated")

def _try_import_generated():
    try:
        from proto.generated import plc_data_pb2 as _pb2
        return _pb2
    except ImportError:
        return None

def _generate_proto():
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "generated")
    os.makedirs(out_dir, exist_ok=True)

    init_path = os.path.join(out_dir, "__init__.py")
    if not os.path.exists(init_path):
        with open(init_path, "w") as f:
            pass

    try:
        from grpc_tools import protoc as _protoc
        import grpc_tools.protoc as protoc_module

        result = protoc_module.main([
            f"--proto_path={_proto_dir}",
            f"--python_out={out_dir}",
            _proto_file,
        ])
        if result == 0:
            open(_generated_marker, "w").close()
            return True
    except ImportError:
        pass

    try:
        import subprocess
        result = subprocess.run(
            ["protoc", f"--proto_path={_proto_dir}", f"--python_out={out_dir}", _proto_file],
            capture_output=True,
        )
        if result.returncode == 0:
            open(_generated_marker, "w").close()
            return True
    except FileNotFoundError:
        pass

    return False


_pb2_module = _try_import_generated()

if _pb2_module is None:
    if _generate_proto():
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "generated"))
        try:
            import plc_data_pb2 as _pb2_module
        except ImportError:
            _pb2_module = None

if _pb2_module is not None:
    PlcDataFrame = _pb2_module.PlcDataFrame
    PlcDataPoint = _pb2_module.PlcDataPoint
    S7Header = _pb2_module.S7Header
    AlertEvent = _pb2_module.AlertEvent
    HeartbeatMessage = _pb2_module.HeartbeatMessage
    BatchPlcDataFrame = _pb2_module.BatchPlcDataFrame
    DataType = _pb2_module.DataType
    Quality = _pb2_module.Quality
    DATA_TYPE_UNKNOWN = _pb2_module.DATA_TYPE_UNKNOWN
    DATA_TYPE_BOOL = _pb2_module.DATA_TYPE_BOOL
    DATA_TYPE_INT8 = _pb2_module.DATA_TYPE_INT8
    DATA_TYPE_UINT8 = _pb2_module.DATA_TYPE_UINT8
    DATA_TYPE_INT16 = _pb2_module.DATA_TYPE_INT16
    DATA_TYPE_UINT16 = _pb2_module.DATA_TYPE_UINT16
    DATA_TYPE_INT32 = _pb2_module.DATA_TYPE_INT32
    DATA_TYPE_UINT32 = _pb2_module.DATA_TYPE_UINT32
    DATA_TYPE_FLOAT32 = _pb2_module.DATA_TYPE_FLOAT32
    DATA_TYPE_FLOAT64 = _pb2_module.DATA_TYPE_FLOAT64
    QUALITY_UNKNOWN = _pb2_module.QUALITY_UNKNOWN
    QUALITY_GOOD = _pb2_module.QUALITY_GOOD
    QUALITY_UNCERTAIN = _pb2_module.QUALITY_UNCERTAIN
    QUALITY_BAD = _pb2_module.QUALITY_BAD
else:
    from enum import IntEnum

    class DataType(IntEnum):
        DATA_TYPE_UNKNOWN = 0
        DATA_TYPE_BOOL = 1
        DATA_TYPE_INT8 = 2
        DATA_TYPE_UINT8 = 3
        DATA_TYPE_INT16 = 4
        DATA_TYPE_UINT16 = 5
        DATA_TYPE_INT32 = 6
        DATA_TYPE_UINT32 = 7
        DATA_TYPE_FLOAT32 = 8
        DATA_TYPE_FLOAT64 = 9

        @classmethod
        def Name(cls, number):
            for member in cls:
                if member.value == number:
                    return member.name
            return "DATA_TYPE_UNKNOWN"

    class Quality(IntEnum):
        QUALITY_UNKNOWN = 0
        QUALITY_GOOD = 1
        QUALITY_UNCERTAIN = 2
        QUALITY_BAD = 3

    DATA_TYPE_UNKNOWN = DataType.DATA_TYPE_UNKNOWN
    DATA_TYPE_BOOL = DataType.DATA_TYPE_BOOL
    DATA_TYPE_INT8 = DataType.DATA_TYPE_INT8
    DATA_TYPE_UINT8 = DataType.DATA_TYPE_UINT8
    DATA_TYPE_INT16 = DataType.DATA_TYPE_INT16
    DATA_TYPE_UINT16 = DataType.DATA_TYPE_UINT16
    DATA_TYPE_INT32 = DataType.DATA_TYPE_INT32
    DATA_TYPE_UINT32 = DataType.DATA_TYPE_UINT32
    DATA_TYPE_FLOAT32 = DataType.DATA_TYPE_FLOAT32
    DATA_TYPE_FLOAT64 = DataType.DATA_TYPE_FLOAT64
    QUALITY_UNKNOWN = Quality.QUALITY_UNKNOWN
    QUALITY_GOOD = Quality.QUALITY_GOOD
    QUALITY_UNCERTAIN = Quality.QUALITY_UNCERTAIN
    QUALITY_BAD = Quality.QUALITY_BAD

    class _StubMessage:
        def __init__(self, **kwargs):
            for k, v in kwargs.items():
                setattr(self, k, v)

        def ParseFromString(self, data):
            pass

        def SerializeToString(self):
            return b""

        def HasField(self, name):
            return getattr(self, name, None) is not None

        def WhichOneof(self, name):
            return None

    class PlcDataPoint(_StubMessage):
        def __init__(self, **kwargs):
            self.plc_id = ""
            self.tag_name = ""
            self.data_type = 0
            self.bool_val = False
            self.int_val = 0
            self.uint_val = 0
            self.float_val = 0.0
            self.double_val = 0.0
            self.quality = 0
            self.timestamp_ns = 0
            self.db_number = 0
            self.offset = 0
            self.area = 0
            super().__init__(**kwargs)

    class PlcDataFrame(_StubMessage):
        def __init__(self, **kwargs):
            self.frame_id = ""
            self.plc_id = ""
            self.collect_timestamp_ns = 0
            self.data_points = []
            self.s7_header = None
            self.sequence_number = 0
            super().__init__(**kwargs)

    class S7Header(_StubMessage):
        def __init__(self, **kwargs):
            self.protocol_id = 0
            self.msg_type = 0
            self.redundancy_id = 0
            self.pdu_length = 0
            super().__init__(**kwargs)

    class AlertEvent(_StubMessage):
        def __init__(self, **kwargs):
            self.alert_id = ""
            self.plc_id = ""
            self.tag_name = ""
            self.data_type = 0
            self.observed_value = 0.0
            self.mean = 0.0
            self.stddev = 0.0
            self.sigma_level = 0.0
            self.window_size = 0
            self.event_timestamp_ns = 0
            self.severity = ""
            super().__init__(**kwargs)

    class HeartbeatMessage(_StubMessage):
        def __init__(self, **kwargs):
            self.heartbeat_id = 0
            self.timestamp_ns = 0
            self.source_node = ""
            self.node_type = ""
            self.cpu_usage_percent = 0.0
            self.memory_usage_mb = 0.0
            self.messages_forwarded = 0
            self.messages_dropped = 0
            self.uptime_ms = 0
            self.status = ""
            super().__init__(**kwargs)

    class BatchPlcDataFrame(_StubMessage):
        def __init__(self, **kwargs):
            self.batch_id = 0
            self.first_timestamp_ns = 0
            self.last_timestamp_ns = 0
            self.frame_count = 0
            self.frames = []
            super().__init__(**kwargs)

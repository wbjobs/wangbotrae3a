package config

import (
	"os"
	"time"
)

type Config struct {
	ClickHouseAddr         string
	ClickHouseDatabase     string
	ClickHouseTable        string
	ClickHouseUser         string
	ClickHousePassword     string
	ClickHouseAsyncInsert  bool
	PerfBufferPages        int
	BatchSize              int
	FlushInterval          time.Duration
	BPFObjPath            string
	HTTPBinaryPath        string
	HTTPFuncSymbol        string
	SampleRate            uint32
	AutoThrottle          bool
	WorkerCount           int
	WriterCount           int
}

func Default() *Config {
	return &Config{
		ClickHouseAddr:        envOr("CLICKHOUSE_ADDR", "localhost:9000"),
		ClickHouseDatabase:    envOr("CLICKHOUSE_DB", "tracing"),
		ClickHouseTable:       envOr("CLICKHOUSE_TABLE", "trace_events"),
		ClickHouseUser:        envOr("CLICKHOUSE_USER", "default"),
		ClickHousePassword:    envOr("CLICKHOUSE_PASS", ""),
		ClickHouseAsyncInsert: true,
		PerfBufferPages:       256,
		BatchSize:             10000,
		FlushInterval:         100 * time.Millisecond,
		BPFObjPath:           envOr("BPF_OBJ_PATH", "probe/bpf/tracer.bpf.o"),
		HTTPBinaryPath:       envOr("HTTP_BINARY_PATH", ""),
		HTTPFuncSymbol:       envOr("HTTP_FUNC_SYMBOL", "http_request"),
		SampleRate:           0,
		AutoThrottle:         true,
		WorkerCount:          4,
		WriterCount:          2,
	}
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

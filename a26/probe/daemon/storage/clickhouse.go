package storage

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2"
	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"

	"tracer-daemon/perf"
)

type ClickHouseStorage struct {
	conn        driver.Conn
	table       string
	alertTable  string
	asyncInsert bool
	writePool   chan struct{}
	mu          sync.RWMutex
	stats       WriteStats
}

type WriteStats struct {
	TotalBatches   uint64
	TotalRows      uint64
	TotalBytes     uint64
	WriteErrors    uint64
	AvgWriteTimeMs float64
}

type clickhouseEvent struct {
	EventType  string    `ch:"event_type"`
	Timestamp  time.Time `ch:"timestamp"`
	EventDate  time.Time `ch:"event_date"`
	PID        uint32    `ch:"pid"`
	TID        uint32    `ch:"tid"`
	Comm       string    `ch:"comm"`
	Saddr      *string   `ch:"saddr"`
	Daddr      *string   `ch:"daddr"`
	Dport      *uint16   `ch:"dport"`
	UID        *uint32   `ch:"uid"`
	RetCode    int32     `ch:"ret_code"`
	URL        *string   `ch:"url"`
	StatusCode *uint16   `ch:"status_code"`
	DurationMs *float64  `ch:"duration_ms"`
	Args       *string   `ch:"args"`
	StackID    *int32    `ch:"stack_id"`
}

type clickhouseAlert struct {
	AlertType   uint32    `ch:"alert_type"`
	Timestamp   time.Time `ch:"timestamp"`
	DropRatePct uint32    `ch:"drop_rate_pct"`
	SampleRate  uint32    `ch:"sample_rate"`
	QueueLen    uint32    `ch:"queue_len"`
	Message     string    `ch:"message"`
}

func New(addr, database, table, user, password string, asyncInsert bool, writerCount int) (*ClickHouseStorage, error) {
	opts, err := clickhouse.ParseDSN(fmt.Sprintf(
		"clickhouse://%s:%s@%s/%s?dial_timeout=10s&max_execution_time=60",
		user, password, addr, database))
	if err != nil {
		return nil, fmt.Errorf("parsing dsn: %w", err)
	}

	opts.Settings = clickhouse.Settings{
		"async_insert":                 asyncInsert,
		"wait_for_async_insert":        0,
		"async_insert_max_data_size":   100 * 1024 * 1024,
		"async_insert_busy_timeout_ms": 50,
	}

	conn, err := clickhouse.Open(opts)
	if err != nil {
		return nil, fmt.Errorf("opening clickhouse: %w", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := conn.Ping(ctx); err != nil {
		return nil, fmt.Errorf("pinging clickhouse: %w", err)
	}

	s := &ClickHouseStorage{
		conn:        conn,
		table:       table,
		alertTable:  table + "_alerts",
		asyncInsert: asyncInsert,
		writePool:   make(chan struct{}, writerCount),
	}

	if err := s.ensureSchema(); err != nil {
		return nil, fmt.Errorf("ensuring schema: %w", err)
	}

	return s, nil
}

func (s *ClickHouseStorage) ensureSchema() error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	ddl := fmt.Sprintf(`
	CREATE TABLE IF NOT EXISTS %s (
		event_type   Enum8('tcp_connect' = 1, 'http_request' = 2),
		timestamp    DateTime64(3, 'UTC'),
		event_date   Date MATERIALIZED toDate(timestamp),
		pid          UInt32,
		tid          UInt32,
		comm         LowCardinality(String),
		saddr        Nullable(String),
		daddr        Nullable(String),
		dport        Nullable(UInt16),
		uid          Nullable(UInt32),
		ret_code     Int32,
		url          Nullable(String),
		status_code  Nullable(UInt16),
		duration_ms  Nullable(Float64),
		args         Nullable(String),
		stack_id     Nullable(Int32),
		INDEX idx_stack_id stack_id TYPE minmax GRANULARITY 1
	)
	ENGINE = SummingMergeTree()
	PARTITION BY (event_type, toYYYYMM(timestamp))
	ORDER BY (event_type, event_date, comm, timestamp, pid)
	SETTINGS index_granularity = 8192, parts_to_throw_insert = 1000000
	`, s.table)

	if err := s.conn.Exec(ctx, ddl); err != nil {
		return fmt.Errorf("exec ddl: %w", err)
	}

	alertDDL := fmt.Sprintf(`
	CREATE TABLE IF NOT EXISTS %s (
		alert_type   Enum8('high_drop_rate' = 1, 'high_sample_rate' = 2, 'queue_backup' = 3),
		timestamp    DateTime DEFAULT now(),
		drop_rate_pct UInt32 DEFAULT 0,
		sample_rate  UInt32 DEFAULT 0,
		queue_len    UInt32 DEFAULT 0,
		message      String
	)
	ENGINE = MergeTree()
	PARTITION BY toYYYYMM(timestamp)
	ORDER BY (alert_type, timestamp)
	TTL timestamp + INTERVAL 30 DAY
	`, s.alertTable)

	if err := s.conn.Exec(ctx, alertDDL); err != nil {
		return fmt.Errorf("exec alert ddl: %w", err)
	}

	_ = s.conn.Exec(ctx, fmt.Sprintf(
		"ALTER TABLE %s MODIFY TTL toDateTime(timestamp) + INTERVAL 7 DAY", s.table))

	return nil
}

func (s *ClickHouseStorage) WriteBatch(ctx context.Context, events []perf.CleanEvent) error {
	if len(events) == 0 {
		return nil
	}

	s.writePool <- struct{}{}
	defer func() { <-s.writePool }()

	start := time.Now()
	rows := make([]clickhouseEvent, 0, len(events))
	var alerts []clickhouseAlert

	for _, evt := range events {
		if evt.IsAlert {
			a := evt.Alert
			alerts = append(alerts, clickhouseAlert{
				AlertType:   a.AlertType,
				Timestamp:   time.UnixMilli(a.Timestamp),
				DropRatePct: a.DropRatePct,
				SampleRate:  a.SampleRate,
				QueueLen:    a.QueueLen,
				Message:     a.Message,
			})
			continue
		}

		if evt.IsHTTP {
			h := evt.HTTP
			url := h.URL
			status := h.StatusCode
			dur := h.DurationMs
			args := h.Args
			stackID := h.StackID

			rows = append(rows, clickhouseEvent{
				EventType:  "http_request",
				Timestamp:  time.UnixMilli(h.Timestamp),
				PID:        h.PID,
				TID:        h.TID,
				Comm:       h.Comm,
				Saddr:      nil,
				Daddr:      nil,
				Dport:      nil,
				UID:        nil,
				RetCode:    h.RetCode,
				URL:        &url,
				StatusCode: &status,
				DurationMs: &dur,
				Args:       &args,
				StackID:    &stackID,
			})
		} else {
			t := evt.TCP
			saddr := t.Saddr
			daddr := t.Daddr
			dport := t.Dport
			uid := t.UID
			stackID := t.StackID

			rows = append(rows, clickhouseEvent{
				EventType:  "tcp_connect",
				Timestamp:  time.UnixMilli(t.Timestamp),
				PID:        t.PID,
				TID:        t.TID,
				Comm:       t.Comm,
				Saddr:      &saddr,
				Daddr:      &daddr,
				Dport:      &dport,
				UID:        &uid,
				RetCode:    t.RetCode,
				URL:        nil,
				StatusCode: nil,
				DurationMs: nil,
				Args:       nil,
				StackID:    &stackID,
			})
		}
	}

	if len(rows) > 0 {
		batch, err := s.conn.PrepareBatch(ctx, fmt.Sprintf(
			"INSERT INTO %s (event_type, timestamp, pid, tid, comm, saddr, daddr, dport, uid, ret_code, url, status_code, duration_ms, args, stack_id)",
			s.table,
		))
		if err != nil {
			s.updateStats(false, len(events), 0, start)
			return fmt.Errorf("prepare batch: %w", err)
		}

		for _, r := range rows {
			if err := batch.Append(
				r.EventType, r.Timestamp, r.PID, r.TID, r.Comm,
				r.Saddr, r.Daddr, r.Dport, r.UID, r.RetCode,
				r.URL, r.StatusCode, r.DurationMs, r.Args, r.StackID,
			); err != nil {
				s.updateStats(false, len(events), 0, start)
				batch.Abort()
				return fmt.Errorf("batch append: %w", err)
			}
		}

		if err := batch.Send(); err != nil {
			s.updateStats(false, len(events), 0, start)
			return fmt.Errorf("batch send: %w", err)
		}
	}

	if len(alerts) > 0 {
		alertBatch, err := s.conn.PrepareBatch(ctx, fmt.Sprintf(
			"INSERT INTO %s (alert_type, timestamp, drop_rate_pct, sample_rate, queue_len, message)",
			s.alertTable,
		))
		if err != nil {
			log.Printf("prepare alert batch: %v", err)
		} else {
			for _, a := range alerts {
				var alertTypeStr string
				switch a.AlertType {
				case 1:
					alertTypeStr = "high_drop_rate"
				case 2:
					alertTypeStr = "high_sample_rate"
				default:
					alertTypeStr = "queue_backup"
				}
				if err := alertBatch.Append(
					alertTypeStr, a.Timestamp,
					a.DropRatePct, a.SampleRate, a.QueueLen, a.Message,
				); err != nil {
					log.Printf("alert batch append: %v", err)
				}
			}
			if err := alertBatch.Send(); err != nil {
				log.Printf("alert batch send: %v", err)
			}
		}
	}

	elapsed := float64(time.Since(start).Microseconds()) / 1000.0
	s.updateStats(true, len(events), uint64(len(events)*200), start)

	if len(rows) > 0 {
		log.Printf("wrote %d events to clickhouse in %.2fms", len(rows), elapsed)
	}
	if len(alerts) > 0 {
		log.Printf("wrote %d alerts to clickhouse", len(alerts))
	}

	return nil
}

func (s *ClickHouseStorage) WriteAlert(ctx context.Context, alert *perf.AlertEvent) error {
	s.writePool <- struct{}{}
	defer func() { <-s.writePool }()

	var alertTypeStr string
	switch alert.AlertType {
	case 1:
		alertTypeStr = "high_drop_rate"
	case 2:
		alertTypeStr = "high_sample_rate"
	default:
		alertTypeStr = "queue_backup"
	}

	return s.conn.Exec(ctx,
		fmt.Sprintf("INSERT INTO %s (alert_type, timestamp, drop_rate_pct, sample_rate, queue_len, message) VALUES (?, ?, ?, ?, ?, ?)",
			s.alertTable),
		alertTypeStr, time.UnixMilli(alert.Timestamp),
		alert.DropRatePct, alert.SampleRate, alert.QueueLen, alert.Message,
	)
}

func (s *ClickHouseStorage) updateStats(success bool, rows int, bytes uint64, start time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()

	elapsed := float64(time.Since(start).Microseconds()) / 1000.0
	s.stats.TotalBatches++
	if success {
		s.stats.TotalRows += uint64(rows)
		s.stats.TotalBytes += bytes
		n := float64(s.stats.TotalBatches)
		s.stats.AvgWriteTimeMs = (s.stats.AvgWriteTimeMs*(n-1) + elapsed) / n
	} else {
		s.stats.WriteErrors++
	}
}

func (s *ClickHouseStorage) GetStats() WriteStats {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.stats
}

func (s *ClickHouseStorage) Close() error {
	return s.conn.Close()
}

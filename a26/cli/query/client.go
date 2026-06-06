package query

import (
	"context"
	"fmt"
	"time"

	"github.com/ClickHouse/clickhouse-go/v2"
	"github.com/ClickHouse/clickhouse-go/v2/lib/driver"
)

type LatencyRecord struct {
	Service    string
	URL        string
	DurationMs float64
	PID        uint32
	StatusCode uint16
	Timestamp  time.Time
	StackID    *int32
}

type StackFrame struct {
	Address uint64
	Symbol  string
	File    string
	Line    int
}

type StackTraceRecord struct {
	Service    string
	URL        string
	DurationMs float64
	PID        uint32
	StatusCode uint16
	Timestamp  time.Time
	StackID    int32
	Frames     []StackFrame
}

type ErrorRateRecord struct {
	Service       string
	TotalRequests int64
	ErrorCount    int64
	ErrorRate     float64
	TopErrorURLs  []URLErrorCount
}

type URLErrorCount struct {
	URL   string
	Count int64
}

type Client struct {
	conn  driver.Conn
	table string
}

func New(addr, database, user, password, table string) (*Client, error) {
	opts, err := clickhouse.ParseDSN(fmt.Sprintf(
		"clickhouse://%s:%s@%s/%s?dial_timeout=10s&max_execution_time=30",
		user, password, addr, database))
	if err != nil {
		return nil, fmt.Errorf("parsing dsn: %w", err)
	}

	opts.Settings = clickhouse.Settings{
		"optimize_read_in_order":               1,
		"use_index_for_in_with_subqueries":     1,
		"max_parallel_replicas":                2,
		"parallel_replicas_count":              2,
		"allow_experimental_parallel_reading_from_replicas": 1,
		"prefer_localhost_replica":             1,
		"force_index_by_date":                  1,
		"force_data_skipping_indices":          1,
		"max_bytes_to_read":                    10 * 1024 * 1024 * 1024,
		"read_overflow_mode":                   "throw",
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

	return &Client{conn: conn, table: table}, nil
}

func buildPartitionFilter(dur time.Duration) string {
	now := time.Now().UTC()
	months := make([]string, 0, 3)
	months = append(months, fmt.Sprintf("%d", now.Year()*100+int(now.Month())))
	prev := now.AddDate(0, -1, 0)
	months = append(months, fmt.Sprintf("%d", prev.Year()*100+int(prev.Month())))
	prev2 := now.AddDate(0, -2, 0)
	months = append(months, fmt.Sprintf("%d", prev2.Year()*100+int(prev2.Month())))

	return fmt.Sprintf("toYYYYMM(timestamp) IN (%s, %s, %s)",
		months[0], months[1], months[2])
}

func (c *Client) QueryTopLatency(topN int, dur time.Duration, service string) ([]LatencyRecord, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	partitionFilter := buildPartitionFilter(dur)
	seconds := int(dur.Seconds())

	query := fmt.Sprintf(`
		SELECT comm, url, duration_ms, pid, status_code, timestamp
		FROM %s
		PREWHERE event_type = 'http_request'
		  AND duration_ms IS NOT NULL
		  AND %s
		  AND event_date >= today() - INTERVAL 2 DAY
		  AND timestamp >= now() - INTERVAL %d SECOND
	`, c.table, partitionFilter, seconds)

	if service != "" {
		query += fmt.Sprintf(" AND comm = '%s'", service)
	}

	query += fmt.Sprintf(" ORDER BY duration_ms DESC LIMIT %d SETTINGS optimize_aggregation_in_order = 1", topN)

	rows, err := c.conn.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("querying top latency: %w (query: %s)", err, query)
	}
	defer rows.Close()

	var records []LatencyRecord
	for rows.Next() {
		var r LatencyRecord
		if err := rows.Scan(&r.Service, &r.URL, &r.DurationMs, &r.PID, &r.StatusCode, &r.Timestamp); err != nil {
			return nil, fmt.Errorf("scanning row: %w", err)
		}
		records = append(records, r)
	}

	return records, rows.Err()
}

func (c *Client) QueryErrorRate(dur time.Duration, service string) ([]ErrorRateRecord, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	partitionFilter := buildPartitionFilter(dur)
	seconds := int(dur.Seconds())

	var serviceFilter string
	if service != "" {
		serviceFilter = fmt.Sprintf("AND comm = '%s'", service)
	}

	query := fmt.Sprintf(`
		SELECT
			comm,
			count() AS total,
			countIf(status_code >= 400) AS errors,
			if(total > 0, errors * 100.0 / total, 0.0) AS error_rate
		FROM %s
		PREWHERE event_type = 'http_request'
		  AND %s
		  AND event_date >= today() - INTERVAL 2 DAY
		  AND timestamp >= now() - INTERVAL %d SECOND
		  %s
		GROUP BY comm
		ORDER BY error_rate DESC
		SETTINGS optimize_aggregation_in_order = 1, group_by_two_level_threshold = 100000
	`, c.table, partitionFilter, seconds, serviceFilter)

	rows, err := c.conn.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("querying error rate: %w", err)
	}
	defer rows.Close()

	var records []ErrorRateRecord
	for rows.Next() {
		var r ErrorRateRecord
		if err := rows.Scan(&r.Service, &r.TotalRequests, &r.ErrorCount, &r.ErrorRate); err != nil {
			return nil, fmt.Errorf("scanning row: %w", err)
		}

		if r.ErrorCount > 0 {
			topURLs, err := c.queryTopErrorURLs(ctx, r.Service, dur)
			if err == nil {
				r.TopErrorURLs = topURLs
			}
		}

		records = append(records, r)
	}

	return records, rows.Err()
}

func (c *Client) queryTopErrorURLs(ctx context.Context, service string, dur time.Duration) ([]URLErrorCount, error) {
	partitionFilter := buildPartitionFilter(dur)
	seconds := int(dur.Seconds())

	query := fmt.Sprintf(`
		SELECT url, count() AS cnt
		FROM %s
		PREWHERE event_type = 'http_request'
		  AND %s
		  AND event_date >= today() - INTERVAL 2 DAY
		  AND status_code >= 400
		  AND comm = '%s'
		  AND timestamp >= now() - INTERVAL %d SECOND
		GROUP BY url
		ORDER BY cnt DESC
		LIMIT 5
		SETTINGS optimize_aggregation_in_order = 1
	`, c.table, partitionFilter, service, seconds)

	rows, err := c.conn.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("querying top error urls: %w", err)
	}
	defer rows.Close()

	var results []URLErrorCount
	for rows.Next() {
		var u URLErrorCount
		if err := rows.Scan(&u.URL, &u.Count); err != nil {
			return nil, fmt.Errorf("scanning url row: %w", err)
		}
		results = append(results, u)
	}

	return results, rows.Err()
}

func (c *Client) Close() error {
	return c.conn.Close()
}

func (c *Client) QueryStackTraceByPID(pid uint32, dur time.Duration, minDurationMs float64, topN int) ([]StackTraceRecord, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	partitionFilter := buildPartitionFilter(dur)
	seconds := int(dur.Seconds())

	query := fmt.Sprintf(`
		SELECT
			comm,
			url,
			duration_ms,
			pid,
			status_code,
			timestamp,
			stack_id
		FROM %s
		PREWHERE event_type = 'http_request'
		  AND duration_ms IS NOT NULL
		  AND stack_id IS NOT NULL
		  AND stack_id >= 0
		  AND %s
		  AND event_date >= today() - INTERVAL 2 DAY
		  AND timestamp >= now() - INTERVAL %d SECOND
		  AND pid = %d
		  AND duration_ms >= %f
		ORDER BY duration_ms DESC
		LIMIT %d
		SETTINGS optimize_aggregation_in_order = 1
	`, c.table, partitionFilter, seconds, pid, minDurationMs, topN)

	rows, err := c.conn.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("querying stack trace by pid: %w", err)
	}
	defer rows.Close()

	var records []StackTraceRecord
	for rows.Next() {
		var r StackTraceRecord
		if err := rows.Scan(&r.Service, &r.URL, &r.DurationMs, &r.PID,
			&r.StatusCode, &r.Timestamp, &r.StackID); err != nil {
			return nil, fmt.Errorf("scanning stack row: %w", err)
		}
		records = append(records, r)
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}

	return records, nil
}

func (c *Client) QueryStackTraceByStackID(stackID int32) ([]uint64, error) {
	return nil, fmt.Errorf("stack addresses must be resolved on the tracing daemon side. Use --binary to load symbols locally.")
}

package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"

	"tracer-daemon/bpf"
	"tracer-daemon/config"
	"tracer-daemon/perf"
	"tracer-daemon/storage"
)

var currentSampleRate atomic.Uint32
var lastAlertSent atomic.Int64

func main() {
	cfg := config.Default()

	tracer, err := bpf.LoadTracer(cfg.BPFObjPath)
	if err != nil {
		log.Fatalf("loading tracer: %v", err)
	}
	defer tracer.Close()

	if cfg.HTTPBinaryPath != "" {
		if err := tracer.LoadSymbols(cfg.HTTPBinaryPath); err != nil {
			log.Printf("warning: loading symbols from %s: %v", cfg.HTTPBinaryPath, err)
		} else {
			log.Printf("loaded symbols from %s", cfg.HTTPBinaryPath)
		}
	}

	if cfg.SampleRate > 0 {
		if err := tracer.SetSampleRate(cfg.SampleRate); err != nil {
			log.Printf("warning: setting sample rate: %v", err)
		}
		currentSampleRate.Store(cfg.SampleRate)
	}

	if err := tracer.AttachKRetprobeTCPConnect(); err != nil {
		log.Fatalf("attaching kretprobe: %v", err)
	}
	log.Println("attached kprobe+kretprobe/tcp_connect")

	if err := tracer.AttachUretprobeHTTP(cfg.HTTPBinaryPath, cfg.HTTPFuncSymbol); err != nil {
		log.Printf("warning: attaching uretprobe: %v", err)
	} else if cfg.HTTPBinaryPath != "" {
		log.Println("attached uprobe+uretprobe/http_request")
	}

	if err := tracer.InitRingReader(); err != nil {
		log.Fatalf("init ring reader: %v", err)
	}

	store, err := storage.New(
		cfg.ClickHouseAddr,
		cfg.ClickHouseDatabase,
		cfg.ClickHouseTable,
		cfg.ClickHouseUser,
		cfg.ClickHousePassword,
		cfg.ClickHouseAsyncInsert,
		cfg.WriterCount,
	)
	if err != nil {
		log.Fatalf("connecting clickhouse: %v", err)
	}
	defer store.Close()

	batchCh := make(chan []perf.CleanEvent, 256)

	processor := perf.NewProcessor(
		cfg.BatchSize,
		cfg.FlushInterval,
		batchCh,
		cfg.WorkerCount,
	)

	if cfg.AutoThrottle {
		processor.SetRateCallback(func(factor uint32) {
			if factor == 0 {
				factor = 1
			}
			newRate := currentSampleRate.Load() * factor
			if newRate == 0 {
				newRate = factor
			}
			if newRate > 32 {
				newRate = 32
			}
			if err := tracer.SetSampleRate(newRate); err == nil {
				currentSampleRate.Store(newRate)
				log.Printf("auto-throttle: sample rate adjusted to 1/%d", newRate)
			}
		})
	}

	processor.Start()
	defer processor.Stop()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	for i := 0; i < cfg.WriterCount; i++ {
		go writeLoop(ctx, store, batchCh, i)
	}

	go selfMonitor(ctx, tracer, store, processor, batchCh, &currentSampleRate)

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM, syscall.SIGUSR1)

	log.Printf("tracer daemon started, ringbuf=%d pages, batch=%d, flush=%v, sample_rate=1/%d",
		cfg.PerfBufferPages, cfg.BatchSize, cfg.FlushInterval, currentSampleRate.Load())

	var ringbufErrors uint64
	var lastSampleRateAdjust int64

	for {
		select {
		case sig := <-sigCh:
			if sig == syscall.SIGUSR1 {
				stats := processor.GetStats()
				chStats := store.GetStats()
				rate, _ := tracer.GetSampleRate()
				dropRate := float64(0)
				if stats.EventsReceived > 0 {
					dropRate = float64(stats.EventsDropped) / float64(stats.EventsReceived) * 100
				}
				log.Printf("=== STATUS ===")
				log.Printf("  Events: recv=%d proc=%d drop=%d drop_rate=%.2f%%",
					stats.EventsReceived, stats.EventsProcessed, stats.EventsDropped, dropRate)
				log.Printf("  Batches: sent=%d avg_size=%.1f",
					stats.BatchesSent, stats.AvgBatchSize)
				log.Printf("  Queue: len=%d ch=%d/%d",
					stats.QueueLength, len(batchCh), cap(batchCh))
				log.Printf("  ClickHouse: rows=%d batches=%d errors=%d avg_write_ms=%.2f",
					chStats.TotalRows, chStats.TotalBatches, chStats.WriteErrors, chStats.AvgWriteTimeMs)
				log.Printf("  SampleRate: 1/%d  RingbufErrors: %d", rate, ringbufErrors)
				continue
			}
			log.Println("shutting down...")
			return
		default:
		}

		evt, err := tracer.ReadEvent()
		if err != nil {
			ringbufErrors++
			log.Printf("read event error: %v (total=%d)", err, ringbufErrors)

			if cfg.AutoThrottle {
				now := time.Now().Unix()
				if now-lastSampleRateAdjust > 10 {
					lastSampleRateAdjust = now
					newRate := currentSampleRate.Load() * 2
					if newRate == 0 {
						newRate = 2
					}
					if newRate > 32 {
						newRate = 32
					}
					if err := tracer.SetSampleRate(newRate); err == nil {
						currentSampleRate.Store(newRate)
						log.Printf("backpressure: sample rate throttled to 1/%d due to ringbuf errors", newRate)
					}
				}
			}
			continue
		}

		if evt.IsAlert {
			clean := perf.CleanEvent{
				IsAlert: true,
				Alert: perf.AlertEvent{
					AlertType:   uint32(evt.Alert.AlertType),
					Timestamp:   int64(evt.Alert.TsNs / 1e6),
					DropRatePct: evt.Alert.DropRatePct,
					SampleRate:  evt.Alert.SampleRate,
					QueueLen:    evt.Alert.QueueLen,
					Message:     trimNull(evt.Alert.Message[:]),
				},
			}
			processor.Add(clean)
			continue
		}

		var clean perf.CleanEvent
		if evt.IsHTTP {
			clean = perf.CleanEvent{
				IsHTTP: true,
				HTTP: perf.CleanHTTPEvent{
					PID:        evt.HTTP.Pid,
					TID:        evt.HTTP.Tid,
					Timestamp:  int64(evt.HTTP.TsNs / 1e6),
					DurationMs: float64(evt.HTTP.DurationNs) / 1e6,
					Comm:       trimNull(evt.HTTP.Comm[:]),
					URL:        trimNull(evt.HTTP.URL[:]),
					StatusCode: evt.HTTP.StatusCode,
					RetCode:    evt.HTTP.Ret,
					Args:       trimNull(evt.HTTP.Args[:]),
					StackID:    evt.HTTP.StackID,
				},
			}
		} else {
			clean = perf.CleanEvent{
				IsHTTP: false,
				TCP: perf.CleanTCPEvent{
					PID:       evt.TCP.Pid,
					TID:       evt.TCP.Tid,
					Timestamp: int64(evt.TCP.TsNs / 1e6),
					Comm:      trimNull(evt.TCP.Comm[:]),
					Saddr:     ipv4Str(evt.TCP.Saddr),
					Daddr:     ipv4Str(evt.TCP.Daddr),
					Dport:     evt.TCP.Dport,
					UID:       evt.TCP.Uid,
					RetCode:   evt.TCP.Ret,
					StackID:   evt.TCP.StackID,
				},
			}
		}

		processor.Add(clean)
	}
}

func selfMonitor(ctx context.Context, tracer *bpf.Tracer, store *storage.ClickHouseStorage,
	processor *perf.EventProcessor, batchCh chan []perf.CleanEvent, sampleRate *atomic.Uint32) {

	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			stats := processor.GetStats()
			dropRate := float64(0)
			if stats.EventsReceived > 100 {
				dropRate = float64(stats.EventsDropped) / float64(stats.EventsReceived) * 100
			}

			chLen := len(batchCh)
			capCh := cap(batchCh)
			queuePct := float64(chLen) / float64(capCh) * 100

			now := time.Now().Unix()
			lastSent := lastAlertSent.Load()

			if dropRate >= 5.0 && now-lastSent > 30 {
				lastAlertSent.Store(now)

				msg := fmt.Sprintf("High drop rate detected: %.2f%% (dropped=%d, received=%d)",
					dropRate, stats.EventsDropped, stats.EventsReceived)
				log.Printf("ALERT: %s", msg)

				rate := sampleRate.Load()
				newRate := rate * 2
				if newRate == 0 {
					newRate = 2
				}
				if newRate > 32 {
					newRate = 32
				}
				if rate != newRate {
					if err := tracer.SetSampleRate(newRate); err == nil {
						sampleRate.Store(newRate)
						log.Printf("auto-throttle: sample rate adjusted to 1/%d due to high drop rate", newRate)
					}
				}

				alert := &perf.AlertEvent{
					AlertType:   1,
					Timestamp:   time.Now().UnixMilli(),
					DropRatePct: uint32(dropRate),
					SampleRate:  newRate,
					QueueLen:    uint32(chLen),
					Message:     msg,
				}
				if err := store.WriteAlert(ctx, alert); err != nil {
					log.Printf("failed to write alert: %v", err)
				}
			}

			if queuePct >= 80 && now-lastSent > 30 {
				lastAlertSent.Store(now)

				msg := fmt.Sprintf("Queue backup: %d/%d (%.1f%%)", chLen, capCh, queuePct)
				log.Printf("ALERT: %s", msg)

				alert := &perf.AlertEvent{
					AlertType:   3,
					Timestamp:   time.Now().UnixMilli(),
					DropRatePct: uint32(dropRate),
					SampleRate:  sampleRate.Load(),
					QueueLen:    uint32(chLen),
					Message:     msg,
				}
				if err := store.WriteAlert(ctx, alert); err != nil {
					log.Printf("failed to write alert: %v", err)
				}
			}
		}
	}
}

func writeLoop(ctx context.Context, store *storage.ClickHouseStorage, ch <-chan []perf.CleanEvent, id int) {
	log.Printf("writer #%d started", id)
	for {
		select {
		case <-ctx.Done():
			log.Printf("writer #%d stopped", id)
			return
		case batch := <-ch:
			if err := store.WriteBatch(ctx, batch); err != nil {
				log.Printf("writer #%d: write batch error: %v", id, err)
			}
		}
	}
}

func trimNull(b []byte) string {
	for i, c := range b {
		if c == 0 {
			return string(b[:i])
		}
	}
	return string(b)
}

func ipv4Str(v uint32) string {
	return fmt.Sprintf("%d.%d.%d.%d",
		byte(v), byte(v>>8), byte(v>>16), byte(v>>24))
}

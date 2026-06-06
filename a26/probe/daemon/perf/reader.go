package perf

import (
	"encoding/binary"
	"fmt"
	"log"
	"sync"
	"sync/atomic"
	"time"
)

type CleanTCPEvent struct {
	PID       uint32
	TID       uint32
	Timestamp int64
	Comm      string
	Saddr     string
	Daddr     string
	Dport     uint16
	UID       uint32
	RetCode   int32
	StackID   int32
}

type CleanHTTPEvent struct {
	PID        uint32
	TID        uint32
	Timestamp  int64
	DurationMs float64
	Comm       string
	URL        string
	StatusCode uint16
	RetCode    int32
	Args       string
	StackID    int32
}

type AlertEvent struct {
	AlertType   uint32
	Timestamp   int64
	DropRatePct uint32
	SampleRate  uint32
	QueueLen    uint32
	Message     string
}

type CleanEvent struct {
	IsHTTP  bool
	IsAlert bool
	TCP     CleanTCPEvent
	HTTP    CleanHTTPEvent
	Alert   AlertEvent
}

type ProcessorStats struct {
	EventsReceived    uint64
	EventsProcessed   uint64
	EventsDropped     uint64
	BatchesSent       uint64
	AvgBatchSize      float64
	AvgProcessNs      uint64
	QueueLength       int32
}

type EventProcessor struct {
	mu          sync.Mutex
	buffer      []CleanEvent
	batchCh     chan []CleanEvent
	batchSize   int
	flushInterval time.Duration
	done        chan struct{}
	stats       ProcessorStats
	wg          sync.WaitGroup
	workerCount int
	rateCallback func(uint32)
	lastAdj     atomic.Int64
}

func NewProcessor(batchSize int, flushInterval time.Duration, batchCh chan []CleanEvent, workerCount int) *EventProcessor {
	if workerCount <= 0 {
		workerCount = 1
	}
	return &EventProcessor{
		buffer:        make([]CleanEvent, 0, batchSize),
		batchCh:       batchCh,
		batchSize:     batchSize,
		flushInterval: flushInterval,
		done:          make(chan struct{}),
		workerCount:   workerCount,
	}
}

func (p *EventProcessor) SetRateCallback(fn func(uint32)) {
	p.rateCallback = fn
}

func (p *EventProcessor) Start() {
	for i := 0; i < p.workerCount; i++ {
		p.wg.Add(1)
		go p.worker(i)
	}
	go p.flushLoop()
	go p.monitorLoop()
}

func (p *EventProcessor) Stop() {
	close(p.done)
	p.wg.Wait()
	p.flush()
}

func (p *EventProcessor) Add(event CleanEvent) {
	atomic.AddUint64(&p.stats.EventsReceived, 1)
	start := time.Now()

	p.mu.Lock()
	p.buffer = append(p.buffer, event)
	atomic.StoreInt32(&p.stats.QueueLength, int32(len(p.buffer)))
	if len(p.buffer) >= p.batchSize {
		batch := p.buffer
		p.buffer = make([]CleanEvent, 0, p.batchSize)
		atomic.StoreInt32(&p.stats.QueueLength, 0)
		p.mu.Unlock()
		p.sendBatch(batch)
	} else {
		p.mu.Unlock()
	}

	elapsed := uint64(time.Since(start).Nanoseconds())
	atomic.StoreUint64(&p.stats.AvgProcessNs,
		(atomic.LoadUint64(&p.stats.AvgProcessNs)+elapsed)/2)
	atomic.AddUint64(&p.stats.EventsProcessed, 1)
}

func (p *EventProcessor) worker(id int) {
	defer p.wg.Done()
	for {
		select {
		case <-p.done:
			return
		}
	}
}

func (p *EventProcessor) flushLoop() {
	ticker := time.NewTicker(p.flushInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			p.flush()
		case <-p.done:
			return
		}
	}
}

func (p *EventProcessor) monitorLoop() {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			stats := p.GetStats()
			queueLen := atomic.LoadInt32(&p.stats.QueueLength)
			chLen := len(p.batchCh)
			capCh := cap(p.batchCh)

			if float64(chLen)/float64(capCh) > 0.7 && p.rateCallback != nil {
				now := time.Now().Unix()
				if now-p.lastAdj.Load() > 10 {
					p.lastAdj.Store(now)
					p.rateCallback(2)
					log.Printf("backpressure: queued=%d/%d, throttling sample rate to 1/2",
						chLen, capCh)
				}
			}

			log.Printf("processor stats: recv=%d proc=%d drop=%d batches=%d avg_batch=%.1f queue=%d ch=%d/%d",
				stats.EventsReceived, stats.EventsProcessed, stats.EventsDropped,
				stats.BatchesSent, stats.AvgBatchSize, queueLen, chLen, capCh)

		case <-p.done:
			return
		}
	}
}

func (p *EventProcessor) flush() {
	p.mu.Lock()
	if len(p.buffer) == 0 {
		p.mu.Unlock()
		return
	}
	batch := p.buffer
	p.buffer = make([]CleanEvent, 0, p.batchSize)
	atomic.StoreInt32(&p.stats.QueueLength, 0)
	p.mu.Unlock()

	p.sendBatch(batch)
}

func (p *EventProcessor) sendBatch(batch []CleanEvent) {
	select {
	case p.batchCh <- batch:
		atomic.AddUint64(&p.stats.BatchesSent, 1)
		n := float64(p.stats.BatchesSent)
		p.stats.AvgBatchSize = (p.stats.AvgBatchSize*(n-1) + float64(len(batch))) / n
	default:
		dropped := uint64(len(batch))
		atomic.AddUint64(&p.stats.EventsDropped, dropped)
		log.Printf("warning: batch channel full, dropping %d events (total dropped: %d)",
			dropped, atomic.LoadUint64(&p.stats.EventsDropped))
	}
}

func (p *EventProcessor) GetStats() ProcessorStats {
	return ProcessorStats{
		EventsReceived:  atomic.LoadUint64(&p.stats.EventsReceived),
		EventsProcessed: atomic.LoadUint64(&p.stats.EventsProcessed),
		EventsDropped:   atomic.LoadUint64(&p.stats.EventsDropped),
		BatchesSent:     atomic.LoadUint64(&p.stats.BatchesSent),
		AvgBatchSize:    p.stats.AvgBatchSize,
		AvgProcessNs:    atomic.LoadUint64(&p.stats.AvgProcessNs),
		QueueLength:     atomic.LoadInt32(&p.stats.QueueLength),
	}
}

func ProcessTCPRaw(raw []byte) (CleanTCPEvent, error) {
	if len(raw) < 56 {
		return CleanTCPEvent{}, fmt.Errorf("tcp event too short: %d", len(raw))
	}

	bo := binary.LittleEndian
	e := CleanTCPEvent{
		PID:       bo.Uint32(raw[4:8]),
		TID:       bo.Uint32(raw[8:12]),
		Timestamp: int64(bo.Uint64(raw[12:20])),
		Saddr:     ipv4Str(bo.Uint32(raw[36:40])),
		Daddr:     ipv4Str(bo.Uint32(raw[40:44])),
		Dport:     bo.Uint16(raw[44:46]),
		UID:       bo.Uint32(raw[46:50]),
		RetCode:   int32(bo.Uint32(raw[50:54])),
		StackID:   int32(bo.Uint32(raw[52:56])),
	}
	e.Comm = trimNull(raw[20:36])
	return e, nil
}

func ProcessHTTPRaw(raw []byte) (CleanHTTPEvent, error) {
	if len(raw) < 224 {
		return CleanHTTPEvent{}, fmt.Errorf("http event too short: %d", len(raw))
	}

	bo := binary.LittleEndian
	e := CleanHTTPEvent{
		PID:        bo.Uint32(raw[4:8]),
		TID:        bo.Uint32(raw[8:12]),
		Timestamp:  int64(bo.Uint64(raw[16:24])),
		DurationMs: float64(bo.Uint64(raw[24:32])) / 1e6,
		StatusCode: bo.Uint16(raw[152:154]),
		RetCode:    int32(bo.Uint32(raw[156:160])),
		StackID:    int32(bo.Uint32(raw[220:224])),
	}
	e.Comm = trimNull(raw[32:48])
	e.URL = trimNull(raw[48:176])
	e.Args = trimNull(raw[160:224])
	return e, nil
}

func ipv4Str(v uint32) string {
	return fmt.Sprintf("%d.%d.%d.%d",
		byte(v), byte(v>>8), byte(v>>16), byte(v>>24))
}

func trimNull(b []byte) string {
	for i, c := range b {
		if c == 0 {
			return string(b[:i])
		}
	}
	return string(b)
}

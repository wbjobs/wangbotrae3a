package bpf

import (
	"debug/elf"
	"debug/gosym"
	"encoding/binary"
	"fmt"
	"sync"

	"github.com/cilium/ebpf"
	"github.com/cilium/ebpf/link"
	"github.com/cilium/ebpf/ringbuf"
)

type EventType uint32

const (
	EventTCPConnect  EventType = 1
	EventHTTPRequest EventType = 2
	EventAlert     EventType = 3
)

type AlertType uint32

const (
	AlertHighDropRate   AlertType = 1
	AlertHighSampleRate AlertType = 2
	AlertQueueBackup  AlertType = 3
)

type TCPConnectEvent struct {
	Type     EventType
	Pid      uint32
	Tid      uint32
	TsNs     uint64
	Comm     [16]byte
	Saddr    uint32
	Daddr    uint32
	Dport    uint16
	Uid      uint32
	Ret      int32
	StackID  int32
}

type HTTPRequestEvent struct {
	Type       EventType
	Pid        uint32
	Tid        uint32
	_          uint32
	TsNs       uint64
	DurationNs uint64
	Comm       [16]byte
	URL        [128]byte
	StatusCode uint16
	Ret        int32
	Args       [64]byte
	StackID    int32
}

type AlertEvent struct {
	Type         EventType
	AlertType    AlertType
	TsNs         uint64
	DropRatePct  uint32
	SampleRate  uint32
	QueueLen    uint32
	Message     [128]byte
}

type StackFrame struct {
	Address uint64
	Symbol  string
	File    string
	Line    int
}

type TraceEvent struct {
	IsHTTP bool
	IsAlert bool
	TCP     TCPConnectEvent
	HTTP    HTTPRequestEvent
	Alert   AlertEvent
}

type SymbolResolver struct {
	symbols map[uint32][]StackFrame
	cache   sync.Map
	pathMap sync.Map
}

type Tracer struct {
	collection *ebpf.Collection
	links      []link.Link
	reader     *ringbuf.Reader
	sampleMap  *ebpf.Map
	stackMap   *ebpf.Map
	mu         sync.RWMutex
	resolver   *SymbolResolver
}

var bo = binary.LittleEndian

func LoadTracer(bpfObjPath string) (*Tracer, error) {
	spec, err := ebpf.LoadCollectionSpec(bpfObjPath)
	if err != nil {
		return nil, fmt.Errorf("loading BPF spec: %w", err)
	}

	coll, err := ebpf.NewCollection(spec)
	if err != nil {
		return nil, fmt.Errorf("creating BPF collection: %w", err)
	}

	return &Tracer{
		collection: coll,
		sampleMap:  coll.Maps["sample_rate"],
		stackMap:   coll.Maps["stackmap"],
		resolver:   NewSymbolResolver(),
	}, nil
}

func NewSymbolResolver() *SymbolResolver {
	return &SymbolResolver{
		symbols: make(map[uint32][]StackFrame),
	}
}

func (r *SymbolResolver) LoadBinary(binaryPath string) error {
	if binaryPath == "" {
		return nil
	}

	cached, ok := r.pathMap.Load(binaryPath)
	if ok {
		return cached.(error)
	}

	err := r.loadELFSymbols(binaryPath)
	r.pathMap.Store(binaryPath, err)
	return err
}

func (r *SymbolResolver) loadELFSymbols(path string) error {
	f, err := elf.Open(path)
	if err != nil {
		return fmt.Errorf("opening elf: %w", err)
	}
	defer f.Close()

	textSec := f.Section(".text")
	if textSec == nil {
		return fmt.Errorf("no .text section")
	}

	symTab, err := f.Symbols()
	if err != nil && err != elf.ErrNoSymbols {
		return fmt.Errorf("reading symbols: %w", err)
	}

	var pclntab []byte
	if sec := f.Section(".gosymtab"); sec != nil {
		pclntab, err = sec.Data()
	}

	var gosymTab *gosym.Table
	if pclntab != nil {
		linetab, _ := f.Section(".gopclntab").Data()
		if linetab != nil {
			gosymTab, err = gosym.NewTable(pclntab, gosym.NewLineTable(linetab, textSec.Addr))
		}
	}

	r.symbols[0] = []StackFrame{}

	base := textSec.Addr

	for _, sym := range symTab {
		if sym.Name == "" || sym.Value == 0 {
			continue
		}
		if sym.Section != elf.SHN_UNDEF {
			continue
		}

		addr := sym.Value - base

		frame := StackFrame{
			Address: sym.Value,
			Symbol:  sym.Name,
		}

		if gosymTab != nil {
			if fn := gosymTab.PCToLine(sym.Value); fn != nil {
				frame.File, frame.Line = fn
			}
		}

		existing := r.symbols[0]
		r.symbols[0] = append(existing, frame)
	}

	return nil
}

func (t *Tracer) LoadSymbols(binaryPath string) error {
	return t.resolver.LoadBinary(binaryPath)
}

func (t *Tracer) ResolveStack(stackID int32) ([]StackFrame, error) {
	if stackID < 0 {
		return nil, fmt.Errorf("invalid stack id: %d", stackID)
	}

	key := uint32(stackID)
	if cached, ok := t.resolver.cache.Load(key); ok {
		return cached.([]StackFrame), nil
	}

	if t.stackMap == nil {
		return nil, fmt.Errorf("stack map not available")
	}

	var addrs [64]uint64
	err := t.stackMap.Lookup(&key, &addrs)
	if err != nil {
		return nil, fmt.Errorf("lookup stack id %d: %w", stackID, err)
	}

	var frames []StackFrame
	for _, addr := range addrs {
		if addr == 0 {
			break
		}

		frame := StackFrame{Address: addr}
		sym := t.findSymbol(addr)
		if sym != nil {
			frame.Symbol = sym.Symbol
			frame.File = sym.File
			frame.Line = sym.Line
		} else {
			frame.Symbol = fmt.Sprintf("0x%x", addr)
		}
		frames = append(frames, frame)
	}

	if len(frames) > 0 {
		t.resolver.cache.Store(key, frames)
	}

	return frames, nil
}

func (t *Tracer) findSymbol(addr uint64) *StackFrame {
	symbols := t.resolver.symbols[0]
	if len(symbols) == 0 {
		return nil
	}

	var best *StackFrame
	for i := range symbols {
		sym := &symbols[i]
		if sym.Address <= addr && (best == nil || sym.Address > best.Address) {
			best = sym
		}
	}
	return best
}

func (t *Tracer) SetSampleRate(rate uint32) error {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.sampleMap == nil {
		return fmt.Errorf("sample_rate map not found")
	}

	key := uint32(0)
	return t.sampleMap.Put(&key, &rate)
}

func (t *Tracer) GetSampleRate() (uint32, error) {
	t.mu.RLock()
	defer t.mu.RUnlock()

	if t.sampleMap == nil {
		return 0, fmt.Errorf("sample_rate map not found")
	}

	key := uint32(0)
	var rate uint32
	err := t.sampleMap.Lookup(&key, &rate)
	return rate, err
}

func (t *Tracer) AttachKRetprobeTCPConnect() error {
	entryProg := t.collection.Programs["trace_tcp_connect_entry"]
	if entryProg == nil {
		return fmt.Errorf("program trace_tcp_connect_entry not found")
	}

	l, err := link.Kprobe("tcp_connect", entryProg)
	if err != nil {
		return fmt.Errorf("attaching kprobe/tcp_connect: %w", err)
	}
	t.links = append(t.links, l)

	retProg := t.collection.Programs["trace_tcp_connect_ret"]
	if retProg == nil {
		return fmt.Errorf("program trace_tcp_connect_ret not found")
	}

	l2, err := link.Kretprobe("tcp_connect", retProg)
	if err != nil {
		return fmt.Errorf("attaching kretprobe/tcp_connect: %w", err)
	}
	t.links = append(t.links, l2)

	return nil
}

func (t *Tracer) AttachUretprobeHTTP(binaryPath, symbol string) error {
	if binaryPath == "" {
		return nil
	}

	ex, err := link.OpenExecutable(binaryPath)
	if err != nil {
		return fmt.Errorf("opening executable: %w", err)
	}

	retProg := t.collection.Programs["trace_http_request_ret"]
	if retProg == nil {
		return fmt.Errorf("program trace_http_request_ret not found")
	}

	l, err := ex.Uretprobe(symbol, retProg, nil)
	if err != nil {
		return fmt.Errorf("attaching uretprobe/http_request: %w", err)
	}
	t.links = append(t.links, l)

	entryProg := t.collection.Programs["trace_http_request_entry"]
	if entryProg != nil {
		l2, err := ex.Uprobe(symbol, entryProg, nil)
		if err != nil {
			return fmt.Errorf("attaching uprobe/http_request: %w", err)
		}
		t.links = append(t.links, l2)
	}

	return nil
}

func (t *Tracer) InitRingReader() error {
	eventsMap := t.collection.Maps["events"]
	if eventsMap == nil {
		return fmt.Errorf("events ringbuf map not found")
	}

	rd, err := ringbuf.NewReader(eventsMap)
	if err != nil {
		return fmt.Errorf("creating ringbuf reader: %w", err)
	}

	t.reader = rd
	return nil
}

func (t *Tracer) ReadEvent() (*TraceEvent, error) {
	record, err := t.reader.Read()
	if err != nil {
		return nil, fmt.Errorf("reading ringbuf event: %w", err)
	}

	raw := record.RawSample
	if len(raw) < 4 {
		return nil, fmt.Errorf("event too short: %d bytes", len(raw))
	}

	eventType := EventType(bo.Uint32(raw[:4]))

	switch eventType {
	case EventTCPConnect:
		var tcp TCPConnectEvent
		if err := decode(raw, &tcp); err != nil {
			return nil, err
		}
		return &TraceEvent{IsHTTP: false, IsAlert: false, TCP: tcp}, nil

	case EventHTTPRequest:
		var http HTTPRequestEvent
		if err := decode(raw, &http); err != nil {
			return nil, err
		}
		return &TraceEvent{IsHTTP: true, IsAlert: false, HTTP: http}, nil

	case EventAlert:
		var alert AlertEvent
		if err := decode(raw, &alert); err != nil {
			return nil, err
		}
		return &TraceEvent{IsHTTP: false, IsAlert: true, Alert: alert}, nil

	default:
		return nil, fmt.Errorf("unknown event type: %d", eventType)
	}
}

func (t *Tracer) Close() error {
	var err error
	if t.reader != nil {
		if e := t.reader.Close(); e != nil {
			err = e
		}
	}
	for _, l := range t.links {
		if e := l.Close(); e != nil && err == nil {
			err = e
		}
	}
	t.collection.Close()
	return err
}

func decode(data []byte, v interface{}) error {
	buf := make([]byte, len(data))
	copy(buf, data)
	r := newReader(buf)
	return binary.Read(r, bo, v)
}

type byteReader struct {
	data []byte
	pos  int
}

func newReader(data []byte) *byteReader {
	return &byteReader{data: data}
}

func (r *byteReader) Read(p []byte) (int, error) {
	if r.pos >= len(r.data) {
		return 0, fmt.Errorf("EOF")
	}
	n := copy(p, r.data[r.pos:])
	r.pos += n
	return n, nil
}

func (r *byteReader) ReadByte() (byte, error) {
	if r.pos >= len(r.data) {
		return 0, fmt.Errorf("EOF")
	}
	b := r.data[r.pos]
	r.pos++
	return b, nil
}

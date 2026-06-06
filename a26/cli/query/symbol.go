package query

import (
	"debug/elf"
	"debug/gosym"
	"fmt"
	"sort"
	"sync"
)

type SymbolResolver struct {
	symbols []symEntry
	cache   sync.Map
	loaded  bool
	path    string
}

type symEntry struct {
	addr uint64
	name string
	file string
	line int
}

func NewSymbolResolver(binaryPath string) *SymbolResolver {
	return &SymbolResolver{path: binaryPath}
}

func (r *SymbolResolver) Load() error {
	if r.path == "" {
		return fmt.Errorf("binary path not specified. Use --binary to specify the Go binary for symbol resolution")
	}

	if r.loaded {
		return nil
	}

	f, err := elf.Open(r.path)
	if err != nil {
		return fmt.Errorf("opening elf: %w", err)
	}
	defer f.Close()

	textSec := f.Section(".text")
	if textSec == nil {
		return fmt.Errorf("no .text section found")
	}

	symTab, err := f.Symbols()
	if err != nil && err != elf.ErrNoSymbols {
		return fmt.Errorf("reading symbols: %w", err)
	}

	var pclntab []byte
	var gosymTab *gosym.Table

	if sec := f.Section(".gosymtab"); sec != nil {
		pclntab, err = sec.Data()
		if err == nil {
			linetab, _ := f.Section(".gopclntab").Data()
			if linetab != nil {
				gosymTab, err = gosym.NewTable(pclntab, gosym.NewLineTable(linetab, textSec.Addr))
			}
		}
	}

	base := textSec.Addr
	r.symbols = make([]symEntry, 0, len(symTab))

	for _, sym := range symTab {
		if sym.Name == "" || sym.Value == 0 || sym.Value < base {
			continue
		}

		entry := symEntry{
			addr: sym.Value,
			name: sym.Name,
		}

		if gosymTab != nil {
			if file, line, fn := gosymTab.PCToLine(sym.Value); fn != nil {
				entry.file = file
				entry.line = line
			}
		}

		r.symbols = append(r.symbols, entry)
	}

	sort.Slice(r.symbols, func(i, j int) bool {
		return r.symbols[i].addr < r.symbols[j].addr
	})

	r.loaded = true
	return nil
}

func (r *SymbolResolver) Resolve(addr uint64) StackFrame {
	frame := StackFrame{Address: addr}

	if cached, ok := r.cache.Load(addr); ok {
		return cached.(StackFrame)
	}

	if len(r.symbols) > 0 {
		idx := sort.Search(len(r.symbols), func(i int) bool {
			return r.symbols[i].addr > addr
		})
		if idx > 0 {
			sym := &r.symbols[idx-1]
			frame.Symbol = sym.name
			frame.File = sym.file
			frame.Line = sym.line
		}
	}

	if frame.Symbol == "" {
		frame.Symbol = fmt.Sprintf("0x%x", addr)
	}

	r.cache.Store(addr, frame)
	return frame
}

func (r *SymbolResolver) ResolveAll(addrs []uint64) []StackFrame {
	frames := make([]StackFrame, 0, len(addrs))
	for _, addr := range addrs {
		if addr == 0 {
			break
		}
		frames = append(frames, r.Resolve(addr))
	}
	return frames
}

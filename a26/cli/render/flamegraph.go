package render

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"tracetool/query"
)

type FlameNode struct {
	Name     string
	Value    float64
	Children []*FlameNode
}

type FlameGraph struct {
	Root     *FlameNode
	MaxDepth int
}

func BuildFlameGraph(records []query.LatencyRecord) *FlameGraph {
	root := &FlameNode{Name: "all", Value: 0}

	serviceMap := make(map[string]*FlameNode)
	for _, r := range records {
		root.Value += r.DurationMs

		svc, exists := serviceMap[r.Service]
		if !exists {
			svc = &FlameNode{Name: r.Service, Value: 0}
			serviceMap[r.Service] = svc
			root.Children = append(root.Children, svc)
		}
		svc.Value += r.DurationMs

		urlNode := findOrCreateChild(svc, shortenURL(r.URL))
		urlNode.Value += r.DurationMs

		statusNode := findOrCreateChild(urlNode, fmt.Sprintf("HTTP %d", r.StatusCode))
		statusNode.Value += r.DurationMs
	}

	sortChildren(root)

	maxD := maxDepth(root, 0)
	return &FlameGraph{Root: root, MaxDepth: maxD}
}

func BuildErrorFlameGraph(records []query.ErrorRateRecord) *FlameGraph {
	root := &FlameNode{Name: "errors", Value: 0}

	for _, r := range records {
		root.Value += float64(r.ErrorCount)

		svc := findOrCreateChild(root, r.Service)
		svc.Value += float64(r.ErrorCount)

		for _, ue := range r.TopErrorURLs {
			urlNode := findOrCreateChild(svc, shortenURL(ue.URL))
			urlNode.Value += float64(ue.Count)
		}
	}

	sortChildren(root)

	maxD := maxDepth(root, 0)
	return &FlameGraph{Root: root, MaxDepth: maxD}
}

func (fg *FlameGraph) RenderASCII(width int) string {
	if fg.Root == nil || fg.Root.Value == 0 {
		return "(no data)"
	}

	var sb strings.Builder
	sb.WriteString(fg.renderHeader(width))
	sb.WriteString(fg.renderLevels(width))
	sb.WriteString(fg.renderFooter(width))
	return sb.String()
}

func (fg *FlameGraph) renderHeader(width int) string {
	var sb strings.Builder
	sb.WriteString("┌" + strings.Repeat("─", width-2) + "┐\n")
	title := " Flame Graph "
	pad := (width - 2 - len(title)) / 2
	if pad < 0 {
		pad = 0
	}
	sb.WriteString("│" + strings.Repeat(" ", pad) + title + strings.Repeat(" ", width-2-pad-len(title)) + "│\n")
	sb.WriteString("├" + strings.Repeat("─", width-2) + "┤\n")
	return sb.String()
}

func (fg *FlameGraph) renderLevels(width int) string {
	var sb strings.Builder
	var levels [][]flameBar

	collectLevels(fg.Root, 0, 0, fg.Root.Value, &levels)

	maxVal := fg.Root.Value
	for depth, bars := range levels {
		indent := strings.Repeat("  ", depth)
		sb.WriteString(fmt.Sprintf("│ Layer %d ", depth))
		if depth > 0 {
			sb.WriteString(strings.Repeat(" ", depth*2-2))
		}
		sb.WriteString("│\n")

		barLine := indent
		for _, bar := range bars {
			barWidth := int(math.Ceil(bar.ratio * float64(width-len(indent)-2)))
			if barWidth < 1 {
				barWidth = 1
			}
			if barWidth > width-len(indent)-2-len(barLine)+len(indent) {
				barWidth = width - len(indent) - 2 - len(barLine) + len(indent)
			}
			if barWidth <= 0 {
				continue
			}

			label := bar.name
			if float64(barWidth) < float64(len(label))+2 {
				if barWidth >= 3 {
					label = label[:barWidth-2] + ".."
				} else {
					label = strings.Repeat("█", barWidth)
				}
			} else {
				padLen := barWidth - len(label) - 2
				if padLen < 0 {
					padLen = 0
				}
				leftPad := padLen / 2
				rightPad := padLen - leftPad
				label = strings.Repeat(" ", leftPad) + label + strings.Repeat(" ", rightPad)
				label = "▓" + label + "▓"
			}

			barLine += label
		}

		if len(barLine) > width-2 {
			barLine = barLine[:width-2]
		}
		padRight := width - 2 - len(barLine)
		if padRight < 0 {
			padRight = 0
		}
		sb.WriteString("│" + barLine + strings.Repeat(" ", padRight) + "│\n")

		pctStr := indent
		for _, bar := range bars {
			barWidth := int(math.Ceil(bar.ratio * float64(width-len(indent)-2)))
			if barWidth < 1 {
				barWidth = 1
			}
			pct := fmt.Sprintf("%.1f%%", bar.value/maxVal*100)
			if float64(barWidth) < float64(len(pct))+2 {
				pct = strings.Repeat(" ", barWidth)
			} else {
				padLen := barWidth - len(pct)
				if padLen < 0 {
					padLen = 0
				}
				leftPad := padLen / 2
				rightPad := padLen - leftPad
				pct = strings.Repeat(" ", leftPad) + pct + strings.Repeat(" ", rightPad)
			}
			pctStr += pct
		}

		if len(pctStr) > width-2 {
			pctStr = pctStr[:width-2]
		}
		padRight2 := width - 2 - len(pctStr)
		if padRight2 < 0 {
			padRight2 = 0
		}
		sb.WriteString("│" + pctStr + strings.Repeat(" ", padRight2) + "│\n")
	}

	return sb.String()
}

func (fg *FlameGraph) renderFooter(width int) string {
	var sb strings.Builder
	sb.WriteString("└" + strings.Repeat("─", width-2) + "┘\n")

	totalStr := fmt.Sprintf("Total: %.2f ms", fg.Root.Value)
	sb.WriteString("  " + totalStr + "\n")
	return sb.String()
}

type flameBar struct {
	name  string
	value float64
	ratio float64
}

func collectLevels(node *FlameNode, depth int, offset float64, total float64, levels *[][]flameBar) {
	for len(*levels) <= depth {
		*levels = append(*levels, []flameBar{})
	}

	ratio := node.Value / total
	if ratio > 1.0 {
		ratio = 1.0
	}

	(*levels)[depth] = append((*levels)[depth], flameBar{
		name:  node.Name,
		value: node.Value,
		ratio: ratio,
	})

	for _, child := range node.Children {
		collectLevels(child, depth+1, offset, total, levels)
		offset += child.Value
	}
}

func findOrCreateChild(parent *FlameNode, name string) *FlameNode {
	for _, c := range parent.Children {
		if c.Name == name {
			return c
		}
	}
	child := &FlameNode{Name: name, Value: 0}
	parent.Children = append(parent.Children, child)
	return child
}

func sortChildren(node *FlameNode) {
	sort.SliceStable(node.Children, func(i, j int) bool {
		return node.Children[i].Value > node.Children[j].Value
	})
	for _, c := range node.Children {
		sortChildren(c)
	}
}

func maxDepth(node *FlameNode, d int) int {
	if len(node.Children) == 0 {
		return d
	}
	maxD := d
	for _, c := range node.Children {
		cd := maxDepth(c, d+1)
		if cd > maxD {
			maxD = cd
		}
	}
	return maxD
}

func shortenURL(url string) string {
	if len(url) > 30 {
		return url[:27] + "..."
	}
	if url == "" {
		return "/"
	}
	return url
}

func RenderCallChain(frames []query.StackFrame) string {
	if len(frames) == 0 {
		return "  (no stack frames)"
	}

	var sb strings.Builder
	for i := len(frames) - 1; i >= 0; i-- {
		frame := frames[i]

		prefix := ""
		connector := ""
		if i == len(frames)-1 {
			prefix = "  ┌─"
		} else if i == 0 {
			prefix = "  └─"
			connector = "▶ "
		} else {
			prefix = "  ├─"
		}

		sb.WriteString(prefix)

		symbol := frame.Symbol
		if symbol == "" {
			symbol = fmt.Sprintf("0x%x", frame.Address)
		}

		if connector != "" {
			sb.WriteString(connector)
		}

		sb.WriteString(symbol)

		if frame.File != "" {
			file := frame.File
			if len(file) > 50 {
				parts := strings.Split(file, "/")
				if len(parts) > 3 {
					file = ".../" + strings.Join(parts[len(parts)-3:], "/")
				}
			}
			sb.WriteString(fmt.Sprintf("  (%s:%d)", file, frame.Line))
		}

		sb.WriteString("\n")
	}

	sb.WriteString("\n  Call Depth: ")
	for i := 0; i < len(frames); i++ {
		if i == len(frames)-1 {
			sb.WriteString("main")
		} else if i == 0 {
			sb.WriteString("http_request")
		} else {
			sb.WriteString("↕")
		}
		if i < len(frames)-1 {
			sb.WriteString(" → ")
		}
	}
	sb.WriteString("\n")

	return sb.String()
}

func BuildStackFlameGraph(records []query.StackTraceRecord) *FlameGraph {
	root := &FlameNode{Name: "root", Value: 0}

	for _, r := range records {
		root.Value += r.DurationMs

		parent := root
		for i := len(r.Frames) - 1; i >= 0; i-- {
			frame := r.Frames[i]
			name := frame.Symbol
			if name == "" {
				name = fmt.Sprintf("0x%x", frame.Address)
			}

			child := findOrCreateChild(parent, name)
			child.Value += r.DurationMs
			parent = child
		}

		leaf := findOrCreateChild(parent, shortenURL(r.URL))
		leaf.Value += r.DurationMs
	}

	sortChildren(root)
	maxD := maxDepth(root, 0)
	return &FlameGraph{Root: root, MaxDepth: maxD}
}


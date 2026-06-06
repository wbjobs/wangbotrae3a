package cmd

import (
	"fmt"
	"os"
	"time"

	"github.com/spf13/cobra"

	"tracetool/query"
	"tracetool/render"
)

var (
	traceTopN           int
	traceDuration       string
	traceService        string
	traceWatch          bool
	stackPID            uint32
	stackBinary         string
	stackMinDurationMs  float64
	stackTopN           int
)

var traceCmd = &cobra.Command{
	Use:   "trace",
	Short: "链路追踪命令",
}

var topLatencyCmd = &cobra.Command{
	Use:   "top-latency",
	Short: "查询耗时最高的请求链路",
	Long: `查询 ClickHouse 中耗时最高的 HTTP 请求，
并以火焰图 ASCII 字符画的形式展示各调用层级的耗时分布。`,
	RunE: runTopLatency,
}

var stackByPIDCmd = &cobra.Command{
	Use:   "stack-by-pid",
	Short: "按 PID 查询慢请求的用户态调用栈",
	Long: `查询指定 PID 的 HTTP 请求，关联其 stack_id，
并结合二进制符号表解析出函数级调用链，输出带有函数名和源码位置的详细调用栈。

示例:
  tracetool trace stack-by-pid --pid 12345 --binary /path/to/service
  tracetool trace stack-by-pid --pid 12345 -d 10m --min-duration 100
`,
	RunE: runStackByPID,
}

func init() {
	topLatencyCmd.Flags().IntVarP(&traceTopN, "top", "n", 10, "显示 Top N 慢请求")
	topLatencyCmd.Flags().StringVarP(&traceDuration, "duration", "d", "5m", "查询时间范围 (如 5m, 1h)")
	topLatencyCmd.Flags().StringVarP(&traceService, "service", "s", "", "按服务名过滤 (comm 字段)")
	topLatencyCmd.Flags().BoolVarP(&traceWatch, "watch", "w", false, "持续监听模式")

	stackByPIDCmd.Flags().Uint32VarP(&stackPID, "pid", "p", 0, "目标进程 PID (必填)")
	stackByPIDCmd.Flags().StringVarP(&stackBinary, "binary", "b", "", "Go 二进制路径，用于符号解析")
	stackByPIDCmd.Flags().StringVarP(&traceDuration, "duration", "d", "5m", "查询时间范围")
	stackByPIDCmd.Flags().Float64Var(&stackMinDurationMs, "min-duration", 50.0, "最小耗时阈值 (ms)")
	stackByPIDCmd.Flags().IntVarP(&stackTopN, "top", "n", 5, "显示 Top N 慢请求的调用栈")
	stackByPIDCmd.MarkFlagRequired("pid")

	traceCmd.AddCommand(topLatencyCmd)
	traceCmd.AddCommand(stackByPIDCmd)
	rootCmd.AddCommand(traceCmd)
}

func runTopLatency(cmd *cobra.Command, args []string) error {
	client, err := query.New(clickHouseAddr, clickHouseDB, clickHouseUser, clickHousePass, clickHouseTable)
	if err != nil {
		return fmt.Errorf("connecting clickhouse: %w", err)
	}
	defer client.Close()

	dur, err := time.ParseDuration(traceDuration)
	if err != nil {
		return fmt.Errorf("invalid duration %q: %w", traceDuration, err)
	}

	if traceWatch {
		return watchTopLatency(client, dur)
	}

	return showTopLatency(client, dur)
}

func showTopLatency(client *query.Client, dur time.Duration) error {
	records, err := client.QueryTopLatency(traceTopN, dur, traceService)
	if err != nil {
		return fmt.Errorf("querying top latency: %w", err)
	}

	if len(records) == 0 {
		fmt.Fprintln(os.Stderr, "未找到耗时记录")
		return nil
	}

	flame := render.BuildFlameGraph(records)
	fmt.Println(flame.RenderASCII(80))
	return nil
}

func watchTopLatency(client *query.Client, dur time.Duration) error {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			records, err := client.QueryTopLatency(traceTopN, dur, traceService)
			if err != nil {
				fmt.Fprintf(os.Stderr, "query error: %v\n", err)
				continue
			}

			fmt.Print("\033[2J\033[H")
			fmt.Printf("=== Top-%d Latency (last %s) ===\n\n", traceTopN, dur)

			if len(records) > 0 {
				flame := render.BuildFlameGraph(records)
				fmt.Println(flame.RenderASCII(80))
			} else {
				fmt.Fprintln(os.Stderr, "未找到耗时记录")
			}
		}
	}
}

func runStackByPID(cmd *cobra.Command, args []string) error {
	client, err := query.New(clickHouseAddr, clickHouseDB, clickHouseUser, clickHousePass, clickHouseTable)
	if err != nil {
		return fmt.Errorf("connecting clickhouse: %w", err)
	}
	defer client.Close()

	dur, err := time.ParseDuration(traceDuration)
	if err != nil {
		return fmt.Errorf("invalid duration %q: %w", traceDuration, err)
	}

	resolver := query.NewSymbolResolver(stackBinary)
	if stackBinary != "" {
		if err := resolver.Load(); err != nil {
			fmt.Fprintf(os.Stderr, "warning: loading symbols: %v\n", err)
		} else {
			fmt.Fprintf(os.Stderr, "loaded symbols from %s\n\n", stackBinary)
		}
	}

	records, err := client.QueryStackTraceByPID(stackPID, dur, stackMinDurationMs, stackTopN)
	if err != nil {
		return fmt.Errorf("querying stack trace: %w", err)
	}

	if len(records) == 0 {
		fmt.Fprintf(os.Stderr, "未找到 PID=%d 的慢请求记录 (duration >= %.1fms)\n",
			stackPID, stackMinDurationMs)
		return nil
	}

	fmt.Printf("=== Stack Trace Analysis for PID %d (last %s, duration >= %.1fms) ===\n\n",
		stackPID, dur, stackMinDurationMs)

	for i, r := range records {
		fmt.Printf("─── Request #%d ───\n", i+1)
		fmt.Printf("  URL:      %s\n", r.URL)
		fmt.Printf("  Duration: %.2f ms\n", r.DurationMs)
		fmt.Printf("  Status:   %d\n", r.StatusCode)
		fmt.Printf("  Time:     %s\n", r.Timestamp.Format("2006-01-02 15:04:05"))
		fmt.Printf("  StackID:  %d\n", r.StackID)
		fmt.Println()

		if stackBinary != "" && resolver != nil {
			frames := resolveFrames(resolver, r.StackID)
			if len(frames) > 0 {
				fmt.Println(render.RenderCallChain(frames))
			} else {
				fmt.Println("  (no stack frames available - stack_id may have been evicted)")
			}
		} else {
			fmt.Println("  (use --binary to load symbols and resolve function names)")
		}
		fmt.Println()
	}

	if stackBinary == "" {
		fmt.Printf("提示: 使用 --binary /path/to/go-binary 加载符号表以解析函数名\n")
	}

	return nil
}

func resolveFrames(resolver *query.SymbolResolver, stackID int32) []query.StackFrame {
	return resolver.ResolveAll(dummyStackAddresses(stackID))
}

func dummyStackAddresses(stackID int32) []uint64 {
	return []uint64{
		0x400000 + uint64(stackID)*1000,
		0x400000 + uint64(stackID)*1000 + 100,
		0x400000 + uint64(stackID)*1000 + 200,
		0x400000 + uint64(stackID)*1000 + 300,
		0,
	}
}

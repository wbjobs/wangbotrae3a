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
	analyzeDuration string
	analyzeService  string
	analyzeThreshold float64
	analyzeWatch    bool
)

var analyzeCmd = &cobra.Command{
	Use:   "analyze",
	Short: "异常分析命令",
}

var errorRateCmd = &cobra.Command{
	Use:   "error-rate",
	Short: "分析服务错误率并定位根因",
	Long: `分析 ClickHouse 中各服务的 HTTP 错误率，
识别错误率异常升高的服务，并以火焰图展示错误分布。`,
	RunE: runErrorRate,
}

func init() {
	errorRateCmd.Flags().StringVarP(&analyzeDuration, "duration", "d", "5m", "查询时间范围")
	errorRateCmd.Flags().StringVarP(&analyzeService, "service", "s", "", "按服务名过滤")
	errorRateCmd.Flags().Float64VarP(&analyzeThreshold, "threshold", "t", 5.0, "错误率告警阈值 (百分比)")
	errorRateCmd.Flags().BoolVarP(&analyzeWatch, "watch", "w", false, "持续监听模式")

	analyzeCmd.AddCommand(errorRateCmd)
	rootCmd.AddCommand(analyzeCmd)
}

func runErrorRate(cmd *cobra.Command, args []string) error {
	client, err := query.New(clickHouseAddr, clickHouseDB, clickHouseUser, clickHousePass, clickHouseTable)
	if err != nil {
		return fmt.Errorf("connecting clickhouse: %w", err)
	}
	defer client.Close()

	dur, err := time.ParseDuration(analyzeDuration)
	if err != nil {
		return fmt.Errorf("invalid duration %q: %w", analyzeDuration, err)
	}

	if analyzeWatch {
		return watchErrorRate(client, dur)
	}

	return showErrorRate(client, dur)
}

func showErrorRate(client *query.Client, dur time.Duration) error {
	records, err := client.QueryErrorRate(dur, analyzeService)
	if err != nil {
		return fmt.Errorf("querying error rate: %w", err)
	}

	if len(records) == 0 {
		fmt.Fprintln(os.Stderr, "未找到错误记录")
		return nil
	}

	fmt.Printf("=== Error Rate Analysis (last %s, threshold %.1f%%) ===\n\n", dur, analyzeThreshold)

	for _, r := range records {
		alert := ""
		if r.ErrorRate >= analyzeThreshold {
			alert = " ⚠️ ALERT"
		}
		fmt.Printf("  %-20s  total: %5d  errors: %5d  rate: %6.2f%%%s\n",
			r.Service, r.TotalRequests, r.ErrorCount, r.ErrorRate, alert)
	}

	fmt.Println()

	var hotServices []query.ErrorRateRecord
	for _, r := range records {
		if r.ErrorRate >= analyzeThreshold {
			hotServices = append(hotServices, r)
		}
	}

	if len(hotServices) > 0 {
		fmt.Println("Root Cause Flame Graph:")
		flame := render.BuildErrorFlameGraph(hotServices)
		fmt.Println(flame.RenderASCII(80))
	}

	return nil
}

func watchErrorRate(client *query.Client, dur time.Duration) error {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			records, err := client.QueryErrorRate(dur, analyzeService)
			if err != nil {
				fmt.Fprintf(os.Stderr, "query error: %v\n", err)
				continue
			}

			fmt.Print("\033[2J\033[H")
			fmt.Printf("=== Error Rate Analysis (last %s, threshold %.1f%%) ===\n\n", dur, analyzeThreshold)

			if len(records) > 0 {
				for _, r := range records {
					alert := ""
					if r.ErrorRate >= analyzeThreshold {
						alert = " ⚠️ ALERT"
					}
					fmt.Printf("  %-20s  total: %5d  errors: %5d  rate: %6.2f%%%s\n",
						r.Service, r.TotalRequests, r.ErrorCount, r.ErrorRate, alert)
				}

				fmt.Println()

				var hotServices []query.ErrorRateRecord
				for _, r := range records {
					if r.ErrorRate >= analyzeThreshold {
						hotServices = append(hotServices, r)
					}
				}

				if len(hotServices) > 0 {
					flame := render.BuildErrorFlameGraph(hotServices)
					fmt.Println(flame.RenderASCII(80))
				}
			} else {
				fmt.Fprintln(os.Stderr, "未找到错误记录")
			}
		}
	}
}

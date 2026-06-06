package cmd

import (
	"fmt"
	"os"

	"github.com/spf13/cobra"
)

var (
	clickHouseAddr string
	clickHouseDB   string
	clickHouseUser string
	clickHousePass string
	clickHouseTable string
)

var rootCmd = &cobra.Command{
	Use:   "tracetool",
	Short: "云原生微服务全链路追踪 CLI 工具",
	Long: `tracetool - 云原生微服务全链路追踪及异常根因分析 CLI

支持 trace top-latency 和 analyze error-rate 命令，
实时查询 ClickHouse 并格式化输出火焰图 ASCII 字符画。`,
}

func Execute() {
	if err := rootCmd.Execute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func init() {
	rootCmd.PersistentFlags().StringVar(&clickHouseAddr, "ch-addr", "localhost:9000", "ClickHouse 地址")
	rootCmd.PersistentFlags().StringVar(&clickHouseDB, "ch-db", "tracing", "ClickHouse 数据库")
	rootCmd.PersistentFlags().StringVar(&clickHouseUser, "ch-user", "default", "ClickHouse 用户")
	rootCmd.PersistentFlags().StringVar(&clickHousePass, "ch-pass", "", "ClickHouse 密码")
	rootCmd.PersistentFlags().StringVar(&clickHouseTable, "ch-table", "trace_events", "ClickHouse 表名")
}

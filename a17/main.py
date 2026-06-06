import time
import threading
import argparse
from datetime import datetime, timezone
from typing import List, Dict, Any

from config import Config
from data_collector import LogGenerator
from data_processor import LogAggregator
from anomaly_detector import AnomalyDetector
from influxdb_writer import get_storage_client

class LogPipeline:
    def __init__(self, use_influxdb: bool = True, batch_size: int = 100):
        self.generator = LogGenerator()
        self.aggregator = LogAggregator()
        self.detector = AnomalyDetector()
        self.storage = get_storage_client(use_influxdb=use_influxdb)
        self.batch_size = batch_size
        self.buffer: List[Dict[str, Any]] = []
        self.running = False
        self.process_thread = None

    def collect_logs(self, duration: int = None):
        end_time = time.time() + duration if duration else None
        log_count = 0
        
        print(f"开始采集日志... (批量大小: {self.batch_size})")
        
        try:
            for log in self.generator.generate_stream():
                self.buffer.append(log)
                log_count += 1
                
                if len(self.buffer) >= self.batch_size:
                    self._process_batch()
                
                if end_time and time.time() >= end_time:
                    break
                
                if log_count % 1000 == 0:
                    print(f"已采集 {log_count} 条日志，当前缓冲区: {len(self.buffer)} 条")
        
        except KeyboardInterrupt:
            print("\n停止采集...")
        finally:
            if self.buffer:
                self._process_batch()
            print(f"总共采集 {log_count} 条日志")

    def _process_batch(self):
        if not self.buffer:
            return
        
        logs = self.buffer.copy()
        self.buffer.clear()
        
        metrics = self.aggregator.aggregate_stream(logs)
        
        if not metrics.empty:
            result = self.detector.detect_combined(metrics)
            
            anomalies = result[result['is_anomaly'] == True]
            if not anomalies.empty:
                print(f"\n{'='*60}")
                print(f"检测到 {len(anomalies)} 个异常点 [{datetime.now(timezone.utc).strftime('%H:%M:%S')}]")
                for _, row in anomalies.iterrows():
                    print(f"  服务: {row['service']:25} | 时间: {row['timestamp'].strftime('%H:%M:%S')} | "
                          f"响应时间: {row['avg_response_time_ms']:7.1f}ms | 错误率: {row['error_rate']:6.2%} | "
                          f"严重程度: {row['anomaly_severity']}")
                print(f"{'='*60}\n")
            
            self.storage.write_metrics(result)

    def start_background(self):
        if self.running:
            return
        
        self.running = True
        self.process_thread = threading.Thread(target=self.collect_logs, daemon=True)
        self.process_thread.start()
        print("后台日志处理已启动")

    def stop(self):
        self.running = False
        if self.process_thread:
            self.process_thread.join(timeout=5)
        if hasattr(self.storage, 'disconnect'):
            self.storage.disconnect()
        print("日志处理已停止")

    def run_once(self, log_count: int = 2000):
        print(f"生成 {log_count} 条测试日志...")
        logs = self.generator.generate_batch(log_count)
        
        print("处理日志...")
        metrics = self.aggregator.aggregate_stream(logs)
        
        if metrics.empty:
            print("没有生成有效指标数据")
            return
        
        print(f"聚合生成 {len(metrics)} 条指标记录")
        
        print("执行异常检测...")
        result = self.detector.detect_combined(metrics)
        
        anomalies = result[result['is_anomaly'] == True]
        print(f"检测到 {len(anomalies)} 个异常点")
        
        print("写入存储...")
        success = self.storage.write_metrics(result)
        print(f"写入{'成功' if success else '失败'}")
        
        return result

    def query_demo(self):
        print("\n" + "="*60)
        print("查询演示")
        print("="*60)
        
        services = self.storage.get_service_list()
        print(f"\n服务列表: {services}")
        
        if services:
            for service in services[:2]:
                print(f"\n--- {service} 指标查询 ---")
                df = self.storage.query_metrics(service=service, start_time="-1h")
                if not df.empty:
                    print(df.tail(5))
            
            print(f"\n--- 异常查询 ---")
            anomalies = self.storage.query_anomalies(min_severity=1)
            if not anomalies.empty:
                print(f"共 {len(anomalies)} 条异常记录")
                print(anomalies[['timestamp', 'service', 'avg_response_time_ms', 
                                'error_rate', 'anomaly_severity']].tail(10))
            else:
                print("没有检测到异常")

def run_demo():
    print("="*60)
    print("多源异构日志异常检测与根因分析系统 - 演示模式")
    print("="*60)
    
    pipeline = LogPipeline(use_influxdb=False)
    
    result = pipeline.run_once(log_count=5000)
    
    pipeline.query_demo()
    
    print("\n" + "="*60)
    print("根因分析 + 关联分析示例")
    print("="*60)
    
    for service in Config.SERVICES:
        analysis = pipeline.detector.analyze_root_cause_with_correlation(result, service)
        if analysis['has_anomalies']:
            print(f"\n{'='*60}")
            print(f"服务: {service}")
            print(f"  异常占比: {analysis['anomaly_percentage']:.2f}%")
            
            if analysis['root_causes']:
                rc = analysis['root_causes'][0]
                print(f"\n  异常原因:")
                for cause in rc['causes']:
                    print(f"    - {cause['type']}: {cause['metric']} = {cause['value']:.2f}, "
                          f"滑动Z-Score = {cause.get('sliding_z_score', cause['z_score']):.2f}")
            
            suspect_services = analysis.get('suspect_services', [])
            if suspect_services:
                print(f"\n  关联嫌疑服务 (皮尔逊相关系数):")
                for i, suspect in enumerate(suspect_services, 1):
                    print(f"    {i}. {suspect['service']}:")
                    print(f"       相关系数: {suspect['correlation']:.4f} ({suspect['correlation_direction']})")
                    print(f"       嫌疑等级: {suspect['suspicion_level']}")
                    print(f"       自身异常: {'是' if suspect['has_own_anomalies'] else '否'} ({suspect['own_anomaly_count']}个)")
            
            topology = analysis.get('topology_graph', {})
            if topology.get('nodes'):
                print(f"\n  拓扑关联图:")
                print(f"    服务节点: {topology['service_count']} 个, 关联边: {topology['edge_count']} 条")
                for node in topology['nodes']:
                    marker = "[异常源]" if node['category'] == 'anomaly_source' else \
                             "[异常]" if node['category'] == 'anomaly' else "[正常]"
                    print(f"    {marker} {node['name']}: 异常数={node['anomaly_count']}, 平均严重度={node['avg_severity']}")
            
            alert = analysis.get('correlation_based_alert', {})
            if alert and alert.get('recommended_investigation_order'):
                print(f"\n  排查建议顺序: {alert['recommended_investigation_order']}")

def run_streaming():
    print("="*60)
    print("多源异构日志异常检测与根因分析系统 - 流式模式")
    print("="*60)
    print("按 Ctrl+C 停止\n")
    
    pipeline = LogPipeline(use_influxdb=True, batch_size=200)
    
    try:
        pipeline.collect_logs()
    except KeyboardInterrupt:
        pass
    finally:
        pipeline.stop()

def run_with_api():
    import subprocess
    import sys
    
    print("启动API服务...")
    api_process = subprocess.Popen(
        [sys.executable, "query_api.py"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT
    )
    
    time.sleep(3)
    
    print("\n" + "="*60)
    print("API服务已启动: http://localhost:8000")
    print("API文档: http://localhost:8000/docs")
    print("="*60)
    
    pipeline = LogPipeline(use_influxdb=False, batch_size=200)
    pipeline.start_background()
    
    try:
        print("\n系统运行中... 按 Ctrl+C 停止")
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\n正在停止系统...")
        pipeline.stop()
        api_process.terminate()
        api_process.wait()
        print("系统已停止")

def main():
    parser = argparse.ArgumentParser(
        description="多源异构日志异常检测与根因分析系统",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  python main.py demo          # 运行演示模式
  python main.py streaming     # 运行流式处理模式
  python main.py api           # 运行API服务+后台处理
  python main.py --logs 10000  # 生成10000条日志并处理
        """
    )
    
    parser.add_argument(
        "mode",
        nargs="?",
        default="demo",
        choices=["demo", "streaming", "api"],
        help="运行模式"
    )
    
    parser.add_argument(
        "--logs",
        type=int,
        default=5000,
        help="演示模式下生成的日志数量"
    )
    
    parser.add_argument(
        "--no-influxdb",
        action="store_true",
        help="不使用InfluxDB，使用内存存储"
    )
    
    parser.add_argument(
        "--batch-size",
        type=int,
        default=200,
        help="处理批量大小"
    )
    
    args = parser.parse_args()
    
    if args.mode == "demo":
        pipeline = LogPipeline(use_influxdb=not args.no_influxdb, batch_size=args.batch_size)
        pipeline.run_once(log_count=args.logs)
        pipeline.query_demo()
    elif args.mode == "streaming":
        run_streaming()
    elif args.mode == "api":
        run_with_api()

if __name__ == "__main__":
    main()

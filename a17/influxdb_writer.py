import pandas as pd
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from influxdb_client import InfluxDBClient, Point, WritePrecision
from influxdb_client.client.write_api import SYNCHRONOUS
from config import Config

class InfluxDBWriter:
    def __init__(self, url: str = None, token: str = None, org: str = None, bucket: str = None):
        self.url = url or Config.INFLUXDB_URL
        self.token = token or Config.INFLUXDB_TOKEN
        self.org = org or Config.INFLUXDB_ORG
        self.bucket = bucket or Config.INFLUXDB_BUCKET
        self.client = None
        self.write_api = None
        self.query_api = None

    def connect(self):
        try:
            self.client = InfluxDBClient(url=self.url, token=self.token, org=self.org)
            self.write_api = self.client.write_api(write_options=SYNCHRONOUS)
            self.query_api = self.client.query_api()
            return True
        except Exception as e:
            print(f"InfluxDB连接失败: {e}")
            return False

    def disconnect(self):
        if self.client:
            self.client.close()
            self.client = None
            self.write_api = None
            self.query_api = None

    def __enter__(self):
        self.connect()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.disconnect()

    def _row_to_point(self, row: pd.Series, measurement: str) -> Point:
        timestamp = row['timestamp']
        if isinstance(timestamp, str):
            timestamp = pd.to_datetime(timestamp)
        if timestamp.tzinfo is None:
            timestamp = timestamp.tz_localize(timezone.utc)
        
        point = Point(measurement) \
            .tag("service", row['service']) \
            .time(timestamp, WritePrecision.NS)
        
        numeric_fields = [
            'avg_response_time_ms', 'request_count', 'response_time_std',
            'response_time_min', 'response_time_max', 'error_count', 'error_rate',
            'p95_response_time_ms', 'p99_response_time_ms',
            'avg_response_time_ms_z_score', 'error_rate_z_score',
            'p95_response_time_ms_z_score', 'anomaly_score_if',
            'anomaly_severity'
        ]
        
        boolean_fields = [
            'avg_response_time_ms_is_anomaly_z', 'error_rate_is_anomaly_z',
            'p95_response_time_ms_is_anomaly_z', 'is_anomaly_z',
            'is_anomaly_if', 'is_anomaly'
        ]
        
        for field in numeric_fields:
            if field in row and pd.notna(row[field]):
                point = point.field(field, float(row[field]))
        
        for field in boolean_fields:
            if field in row and pd.notna(row[field]):
                point = point.field(field, bool(row[field]))
        
        return point

    def write_metrics(self, df: pd.DataFrame, measurement: str = "service_metrics") -> bool:
        if df.empty or not self.write_api:
            return False
        
        try:
            points = []
            for _, row in df.iterrows():
                point = self._row_to_point(row, measurement)
                points.append(point)
            
            if points:
                self.write_api.write(bucket=self.bucket, org=self.org, record=points)
                return True
            return False
        except Exception as e:
            print(f"写入数据失败: {e}")
            return False

    def write_raw_log(self, log: Dict[str, Any], measurement: str = "raw_logs") -> bool:
        if not self.write_api:
            return False
        
        try:
            timestamp = log.get('timestamp', datetime.now(timezone.utc).isoformat())
            if isinstance(timestamp, str):
                timestamp = pd.to_datetime(timestamp)
            if timestamp.tzinfo is None:
                timestamp = timestamp.tz_localize(timezone.utc)
            
            point = Point(measurement) \
                .tag("service", log.get('service', 'unknown')) \
                .tag("status_code", str(log.get('status_code', 'unknown'))) \
                .tag("trace_id", log.get('trace_id', 'unknown')) \
                .tag("user_id", log.get('user_id', 'unknown')) \
                .field("response_time_ms", float(log.get('response_time_ms', 0))) \
                .field("is_error", bool(log.get('is_error', False))) \
                .time(timestamp, WritePrecision.NS)
            
            self.write_api.write(bucket=self.bucket, org=self.org, record=point)
            return True
        except Exception as e:
            print(f"写入原始日志失败: {e}")
            return False

    def query_metrics(self, service: str = None, start_time: str = "-1h", 
                     end_time: str = None, measurement: str = "service_metrics") -> pd.DataFrame:
        if not self.query_api:
            return pd.DataFrame()
        
        try:
            range_filter = f'|> range(start: {start_time}'
            if end_time:
                range_filter += f', stop: {end_time}'
            range_filter += ')'
            
            service_filter = ''
            if service:
                service_filter = f'|> filter(fn: (r) => r["service"] == "{service}")'
            
            query = f'''
                from(bucket: "{self.bucket}")
                    {range_filter}
                    |> filter(fn: (r) => r["_measurement"] == "{measurement}")
                    {service_filter}
                    |> pivot(rowKey:["_time"], columnKey: ["_field"], valueColumn: "_value")
                    |> keep(columns: ["_time", "service", "avg_response_time_ms", "error_rate", 
                                      "request_count", "is_anomaly", "anomaly_severity",
                                      "p95_response_time_ms", "p99_response_time_ms"])
                    |> sort(columns: ["_time"], desc: false)
            '''
            
            tables = self.query_api.query(query, org=self.org)
            data = []
            for table in tables:
                for record in table.records:
                    data.append({
                        'timestamp': record.get_time(),
                        'service': record.values.get('service', ''),
                        'avg_response_time_ms': record.values.get('avg_response_time_ms'),
                        'error_rate': record.values.get('error_rate'),
                        'request_count': record.values.get('request_count'),
                        'is_anomaly': record.values.get('is_anomaly'),
                        'anomaly_severity': record.values.get('anomaly_severity'),
                        'p95_response_time_ms': record.values.get('p95_response_time_ms'),
                        'p99_response_time_ms': record.values.get('p99_response_time_ms')
                    })
            
            return pd.DataFrame(data)
        except Exception as e:
            print(f"查询数据失败: {e}")
            return pd.DataFrame()

    def query_anomalies(self, service: str = None, start_time: str = "-24h",
                       min_severity: int = 1) -> pd.DataFrame:
        df = self.query_metrics(service=service, start_time=start_time)
        if df.empty:
            return df
        
        df = df[df.get('is_anomaly', False) == True]
        if 'anomaly_severity' in df.columns:
            df = df[df['anomaly_severity'] >= min_severity]
        
        return df

    def get_service_list(self, start_time: str = "-7d") -> List[str]:
        if not self.query_api:
            return []
        
        try:
            query = f'''
                from(bucket: "{self.bucket}")
                    |> range(start: {start_time})
                    |> filter(fn: (r) => r["_measurement"] == "service_metrics")
                    |> keep(columns: ["service"])
                    |> distinct(column: "service")
                    |> sort(columns: ["service"])
            '''
            
            tables = self.query_api.query(query, org=self.org)
            services = []
            for table in tables:
                for record in table.records:
                    services.append(record.values.get('service', ''))
            
            return sorted(set(services))
        except Exception as e:
            print(f"获取服务列表失败: {e}")
            return []

class FallbackWriter:
    def __init__(self):
        self.metrics_storage = []
        self.logs_storage = []

    def write_metrics(self, df: pd.DataFrame, measurement: str = "service_metrics") -> bool:
        if df.empty:
            return False
        self.metrics_storage.append({
            'timestamp': datetime.now(timezone.utc).isoformat(),
            'measurement': measurement,
            'data': df.to_dict('records')
        })
        return True

    def write_raw_log(self, log: Dict[str, Any], measurement: str = "raw_logs") -> bool:
        self.logs_storage.append({
            'timestamp': datetime.now(timezone.utc).isoformat(),
            'measurement': measurement,
            'data': log
        })
        return True

    def query_metrics(self, service: str = None, start_time: str = "-1h",
                     end_time: str = None, measurement: str = "service_metrics") -> pd.DataFrame:
        all_data = []
        for item in self.metrics_storage:
            if item['measurement'] == measurement:
                all_data.extend(item['data'])
        
        if not all_data:
            return pd.DataFrame()
        
        df = pd.DataFrame(all_data)
        df['timestamp'] = pd.to_datetime(df['timestamp'])
        
        if service:
            df = df[df['service'] == service]
        
        return df.sort_values('timestamp')

    def query_anomalies(self, service: str = None, start_time: str = "-24h",
                       min_severity: int = 1) -> pd.DataFrame:
        df = self.query_metrics(service=service, start_time=start_time)
        if df.empty:
            return df
        
        df = df[df.get('is_anomaly', False) == True]
        if 'anomaly_severity' in df.columns:
            df = df[df['anomaly_severity'] >= min_severity]
        
        return df

    def get_service_list(self, start_time: str = "-7d") -> List[str]:
        all_data = []
        for item in self.metrics_storage:
            all_data.extend(item['data'])
        
        if not all_data:
            return []
        
        df = pd.DataFrame(all_data)
        return sorted(df['service'].unique().tolist())

def get_storage_client(use_influxdb: bool = True) -> Any:
    if use_influxdb:
        writer = InfluxDBWriter()
        if writer.connect():
            return writer
        else:
            print("InfluxDB不可用，使用内存存储")
    
    return FallbackWriter()

def main():
    from data_collector import LogGenerator
    from data_processor import LogAggregator
    from anomaly_detector import AnomalyDetector
    
    storage = get_storage_client(use_influxdb=False)
    
    generator = LogGenerator()
    logs = generator.generate_batch(2000)
    
    aggregator = LogAggregator()
    metrics = aggregator.aggregate_stream(logs)
    
    detector = AnomalyDetector()
    result = detector.detect_combined(metrics)
    
    print(f"准备写入 {len(result)} 条指标数据")
    
    success = storage.write_metrics(result)
    print(f"写入结果: {'成功' if success else '失败'}")
    
    queried = storage.query_metrics(start_time="-1h")
    print(f"\n查询到 {len(queried)} 条数据")
    
    if not queried.empty:
        print("\n查询结果前5行:")
        pd.set_option('display.max_columns', None)
        pd.set_option('display.width', 200)
        print(queried.head())
    
    anomalies = storage.query_anomalies()
    print(f"\n查询到 {len(anomalies)} 条异常数据")
    
    services = storage.get_service_list()
    print(f"\n服务列表: {services}")
    
    if hasattr(storage, 'disconnect'):
        storage.disconnect()

if __name__ == "__main__":
    main()

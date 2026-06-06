import pandas as pd
import numpy as np
from datetime import datetime, timezone
from typing import List, Dict, Any, Set, Tuple
from config import Config

class LogAggregator:
    def __init__(self, window: str = None):
        self.window = window or Config.AGGREGATION_WINDOW
        self.buffer = []
        self._processed_keys: Set[Tuple] = set()

    def add_logs(self, logs: List[Dict[str, Any]]):
        self.buffer.extend(logs)

    def clear_buffer(self):
        self.buffer = []
        self._processed_keys.clear()

    def to_dataframe(self, logs: List[Dict[str, Any]] = None) -> pd.DataFrame:
        data = logs if logs is not None else self.buffer
        if not data:
            return pd.DataFrame()
        
        df = pd.DataFrame(data)
        df['timestamp'] = pd.to_datetime(df['timestamp'], utc=True)
        df = df.sort_values('timestamp')
        df = df.drop_duplicates(subset=['timestamp', 'service', 'trace_id'])
        return df

    def _normalize_timestamp(self, ts: pd.Timestamp) -> pd.Timestamp:
        if ts.tzinfo is not None:
            ts = ts.tz_convert(timezone.utc)
        else:
            ts = ts.tz_localize(timezone.utc)
        return ts

    def aggregate(self, df: pd.DataFrame = None) -> pd.DataFrame:
        if df is None:
            df = self.to_dataframe()
        
        if df.empty:
            return pd.DataFrame()
        
        if df.index.name == 'timestamp':
            df = df.reset_index()
        
        df = df.copy()
        df['timestamp'] = df['timestamp'].apply(self._normalize_timestamp)
        df = df.set_index('timestamp')
        
        agg_funcs = {
            'response_time_ms': ['mean', 'count', 'std', 'min', 'max'],
            'is_error': ['sum', 'mean']
        }
        
        grouped = df.groupby([
            pd.Grouper(freq=self.window),
            'service'
        ]).agg(agg_funcs)
        
        grouped.columns = ['_'.join(col).strip() for col in grouped.columns.values]
        grouped = grouped.rename(columns={
            'response_time_ms_mean': 'avg_response_time_ms',
            'response_time_ms_count': 'request_count',
            'response_time_ms_std': 'response_time_std',
            'response_time_ms_min': 'response_time_min',
            'response_time_ms_max': 'response_time_max',
            'is_error_sum': 'error_count',
            'is_error_mean': 'error_rate'
        })
        
        grouped = grouped.reset_index()
        grouped['timestamp'] = grouped['timestamp'].apply(self._normalize_timestamp)
        
        p95_df = self._calculate_percentile(df, 95)
        p99_df = self._calculate_percentile(df, 99)
        
        if not p95_df.empty:
            grouped = grouped.merge(p95_df, on=['timestamp', 'service'], how='left')
        if not p99_df.empty:
            grouped = grouped.merge(p99_df, on=['timestamp', 'service'], how='left')
        
        return grouped

    def _calculate_percentile(self, df: pd.DataFrame, percentile: int) -> pd.DataFrame:
        result = []
        for (window_start, service), group in df.groupby([
            pd.Grouper(freq=self.window),
            'service'
        ]):
            pct = np.percentile(group['response_time_ms'], percentile)
            result.append({
                'timestamp': self._normalize_timestamp(window_start),
                'service': service,
                f'p{percentile}_response_time_ms': pct
            })
        
        if not result:
            return pd.DataFrame()
        
        return pd.DataFrame(result)

    def aggregate_stream(self, logs: List[Dict[str, Any]]) -> pd.DataFrame:
        self.add_logs(logs)
        df = self.to_dataframe()
        
        if df.empty:
            return pd.DataFrame()
        
        if 'trace_id' not in df.columns:
            return self.aggregate(df)
        
        df['_agg_key'] = df['timestamp'].dt.floor(self.window).astype(str) + '|' + df['service']
        new_keys = set(df['_agg_key'].unique()) - self._processed_keys
        df = df.drop(columns=['_agg_key'])
        
        if not new_keys:
            return pd.DataFrame()
        
        self._processed_keys.update(new_keys)
        
        return self.aggregate(df)

    def get_service_metrics(self, service_name: str, df: pd.DataFrame = None) -> pd.DataFrame:
        if df is None:
            df = self.aggregate()
        
        if df.empty:
            return pd.DataFrame()
        
        return df[df['service'] == service_name].copy()

    def get_latest_metrics(self, df: pd.DataFrame = None) -> pd.DataFrame:
        if df is None:
            df = self.aggregate()
        
        if df.empty:
            return pd.DataFrame()
        
        latest_time = df['timestamp'].max()
        return df[df['timestamp'] == latest_time].copy()

def process_logs(logs: List[Dict[str, Any]], window: str = None) -> pd.DataFrame:
    aggregator = LogAggregator(window)
    return aggregator.aggregate_stream(logs)

def main():
    from data_collector import LogGenerator
    
    generator = LogGenerator()
    logs = generator.generate_batch(1000)
    
    print(f"生成了 {len(logs)} 条日志")
    print("\n前5条日志:")
    for log in logs[:5]:
        print(log)
    
    aggregator = LogAggregator()
    result = aggregator.aggregate_stream(logs)
    
    print(f"\n聚合结果共 {len(result)} 行")
    print("\n聚合结果前10行:")
    pd.set_option('display.max_columns', None)
    pd.set_option('display.width', 200)
    print(result.head(10))
    
    print("\n各服务最新指标:")
    latest = aggregator.get_latest_metrics(result)
    print(latest)

if __name__ == "__main__":
    main()

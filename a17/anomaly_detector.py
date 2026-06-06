import pandas as pd
import numpy as np
from sklearn.ensemble import IsolationForest
from typing import List, Dict, Any, Tuple, Optional
from config import Config

class AnomalyDetector:
    def __init__(self, z_threshold: float = None, if_contamination: float = None,
                 modified_z_threshold: float = None, sliding_window_size: int = None,
                 correlation_threshold: float = None, top_suspect_count: int = None,
                 correlation_time_window_minutes: int = None):
        self.z_threshold = z_threshold or Config.Z_SCORE_THRESHOLD
        self.modified_z_threshold = modified_z_threshold or Config.MODIFIED_Z_SCORE_THRESHOLD
        self.sliding_window_size = sliding_window_size or Config.SLIDING_WINDOW_SIZE
        self.if_contamination = if_contamination or Config.ISOLATION_FOREST_CONTAMINATION
        self.correlation_threshold = correlation_threshold or Config.CORRELATION_THRESHOLD
        self.top_suspect_count = top_suspect_count or Config.TOP_SUSPECT_COUNT
        self.correlation_time_window_minutes = correlation_time_window_minutes or Config.CORRELATION_TIME_WINDOW_MINUTES
        self.isolation_forest_models = {}
        self.service_baselines = {}

    def calculate_z_score(self, data: pd.Series) -> pd.Series:
        mean = data.mean()
        std = data.std()
        if std == 0 or np.isnan(std):
            return pd.Series(np.zeros(len(data)), index=data.index)
        z_scores = (data - mean) / std
        return z_scores.abs()

    def calculate_modified_z_score(self, data: pd.Series) -> pd.Series:
        median = data.median()
        mad = np.median(np.abs(data - median))
        if mad == 0:
            mad = np.mean(np.abs(data - median)) * 1.253314
        if mad == 0 or np.isnan(mad):
            return pd.Series(np.zeros(len(data)), index=data.index)
        modified_z = 0.6745 * (data - median) / mad
        return modified_z.abs()

    def calculate_sliding_window_z_score(self, series: pd.Series) -> pd.Series:
        n = len(series)
        if n == 0:
            return pd.Series(dtype=float)
        
        result = pd.Series(np.zeros(n), index=series.index)
        window_size = min(self.sliding_window_size, max(n - 1, 1))
        
        for i in range(n):
            start = max(0, i - window_size)
            if i == 0:
                result.iloc[i] = 0.0
                continue
            
            window_data = series.iloc[start:i]
            
            if len(window_data) < 2:
                result.iloc[i] = 0.0
                continue
            
            median = window_data.median()
            mad = np.median(np.abs(window_data - median))
            if mad == 0:
                mad = np.mean(np.abs(window_data - median)) * 1.253314
            if mad == 0 or np.isnan(mad):
                result.iloc[i] = 0.0
                continue
            
            modified_z = 0.6745 * abs(series.iloc[i] - median) / mad
            result.iloc[i] = modified_z
        
        return result

    def detect_z_score(self, df: pd.DataFrame, columns: List[str] = None) -> pd.DataFrame:
        if df.empty:
            return df
        
        df = df.copy()
        columns = columns or ['avg_response_time_ms', 'error_rate', 'p95_response_time_ms']
        
        for service in df['service'].unique():
            service_mask = df['service'] == service
            service_df = df.loc[service_mask].copy()
            service_df = service_df.sort_values('timestamp')
            service_indices = service_df.index
            
            for col in columns:
                if col not in df.columns:
                    continue
                
                series = service_df[col]
                
                global_z = self.calculate_z_score(series)
                df.loc[service_indices, f'{col}_z_score'] = global_z.values
                
                sliding_z = self.calculate_sliding_window_z_score(series)
                df.loc[service_indices, f'{col}_sliding_z_score'] = sliding_z.values
                
                modified_z = self.calculate_modified_z_score(series)
                df.loc[service_indices, f'{col}_modified_z_score'] = modified_z.values
                
                is_anomaly = (
                    (global_z > self.z_threshold) |
                    (sliding_z > self.modified_z_threshold) |
                    (modified_z > self.modified_z_threshold)
                )
                df.loc[service_indices, f'{col}_is_anomaly_z'] = is_anomaly.values
        
        anomaly_columns = [col for col in df.columns if col.endswith('_is_anomaly_z')]
        df['is_anomaly_z'] = df[anomaly_columns].any(axis=1) if anomaly_columns else False
        
        return df

    def detect_isolation_forest(self, df: pd.DataFrame, columns: List[str] = None, retrain: bool = True) -> pd.DataFrame:
        if df.empty:
            return df
        
        df = df.copy()
        columns = columns or ['avg_response_time_ms', 'error_rate', 'p95_response_time_ms', 'request_count']
        
        for service in df['service'].unique():
            service_mask = df['service'] == service
            service_data = df.loc[service_mask, columns].dropna()
            
            if service_data.empty:
                continue
            
            if retrain or service not in self.isolation_forest_models:
                model = IsolationForest(
                    contamination=self.if_contamination,
                    random_state=42,
                    n_estimators=100,
                    max_samples='auto'
                )
                model.fit(service_data)
                self.isolation_forest_models[service] = model
            else:
                model = self.isolation_forest_models[service]
            
            predictions = model.predict(service_data)
            scores = model.decision_function(service_data)
            
            df.loc[service_mask, 'is_anomaly_if'] = predictions == -1
            df.loc[service_mask, 'anomaly_score_if'] = scores
        
        return df

    def detect_combined(self, df: pd.DataFrame) -> pd.DataFrame:
        if df.empty:
            return df
        
        df = self.detect_z_score(df)
        df = self.detect_isolation_forest(df)
        
        df['is_anomaly'] = df['is_anomaly_z'] | df.get('is_anomaly_if', False)
        
        df['anomaly_severity'] = self._calculate_severity(df)
        
        return df

    def _calculate_severity(self, df: pd.DataFrame) -> pd.Series:
        severity = pd.Series(0, index=df.index)
        
        sliding_z_columns = [col for col in df.columns if col.endswith('_sliding_z_score')]
        if sliding_z_columns:
            max_sliding_z = df[sliding_z_columns].max(axis=1)
            severity += pd.cut(
                max_sliding_z,
                bins=[-np.inf, self.modified_z_threshold, 5, 10, np.inf],
                labels=[0, 1, 2, 3]
            ).astype(int)
        else:
            z_columns = [col for col in df.columns if col.endswith('_z_score') and not col.endswith('_modified_z_score') and not col.endswith('_sliding_z_score')]
            if z_columns:
                max_z = df[z_columns].max(axis=1)
                severity += pd.cut(
                    max_z,
                    bins=[-np.inf, self.z_threshold, 5, 10, np.inf],
                    labels=[0, 1, 2, 3]
                ).astype(int)
        
        if 'anomaly_score_if' in df.columns:
            if_score = df['anomaly_score_if'].abs()
            severity += pd.cut(
                if_score,
                bins=[-np.inf, 0.1, 0.3, 0.5, np.inf],
                labels=[0, 1, 2, 3]
            ).astype(int)
        
        if 'error_rate' in df.columns:
            severity += pd.cut(
                df['error_rate'],
                bins=[-0.1, 0.05, 0.15, 0.3, np.inf],
                labels=[0, 1, 2, 3]
            ).astype(int)
        
        return severity

    def analyze_root_cause(self, df: pd.DataFrame, service: str = None) -> Dict[str, Any]:
        if df.empty:
            return {}
        
        analysis_df = df.copy()
        if service:
            analysis_df = analysis_df[analysis_df['service'] == service]
        
        anomalies = analysis_df[analysis_df.get('is_anomaly', False)]
        
        if anomalies.empty:
            return {
                'service': service,
                'has_anomalies': False,
                'anomaly_count': 0
            }
        
        root_causes = []
        
        for _, row in anomalies.iterrows():
            causes = []
            
            sliding_z = row.get('avg_response_time_ms_sliding_z_score', 0)
            modified_z = row.get('avg_response_time_ms_modified_z_score', 0)
            global_z = row.get('avg_response_time_ms_z_score', 0)
            best_z = max(sliding_z, modified_z, global_z)
            
            if best_z > self.z_threshold:
                causes.append({
                    'metric': 'avg_response_time_ms',
                    'type': 'high_latency',
                    'value': row['avg_response_time_ms'],
                    'z_score': global_z,
                    'sliding_z_score': sliding_z,
                    'modified_z_score': modified_z
                })
            
            sliding_z = row.get('error_rate_sliding_z_score', 0)
            modified_z = row.get('error_rate_modified_z_score', 0)
            global_z = row.get('error_rate_z_score', 0)
            best_z = max(sliding_z, modified_z, global_z)
            
            if best_z > self.z_threshold:
                causes.append({
                    'metric': 'error_rate',
                    'type': 'high_error_rate',
                    'value': row['error_rate'],
                    'z_score': global_z,
                    'sliding_z_score': sliding_z,
                    'modified_z_score': modified_z
                })
            
            sliding_z = row.get('p95_response_time_ms_sliding_z_score', 0)
            modified_z = row.get('p95_response_time_ms_modified_z_score', 0)
            global_z = row.get('p95_response_time_ms_z_score', 0)
            best_z = max(sliding_z, modified_z, global_z)
            
            if best_z > self.z_threshold:
                causes.append({
                    'metric': 'p95_response_time_ms',
                    'type': 'tail_latency',
                    'value': row['p95_response_time_ms'],
                    'z_score': global_z,
                    'sliding_z_score': sliding_z,
                    'modified_z_score': modified_z
                })
            
            if causes:
                detection_method = 'sliding_window_z' if any(
                    c.get('sliding_z_score', 0) > self.modified_z_threshold for c in causes
                ) else ('modified_z' if any(
                    c.get('modified_z_score', 0) > self.modified_z_threshold for c in causes
                ) else 'z_score')
                
                root_causes.append({
                    'timestamp': row['timestamp'].isoformat() if hasattr(row['timestamp'], 'isoformat') else str(row['timestamp']),
                    'service': row['service'],
                    'severity': row.get('anomaly_severity', 0),
                    'detection_method': detection_method,
                    'causes': causes
                })
        
        return {
            'service': service,
            'has_anomalies': True,
            'anomaly_count': len(anomalies),
            'total_count': len(analysis_df),
            'anomaly_percentage': (len(anomalies) / len(analysis_df)) * 100,
            'root_causes': root_causes
        }

    def get_anomalies(self, df: pd.DataFrame, service: str = None) -> pd.DataFrame:
        if df.empty:
            return df
        
        result = df[df.get('is_anomaly', False)].copy()
        if service:
            result = result[result['service'] == service]
        return result

    def calculate_correlation_matrix(self, df: pd.DataFrame, 
                                     metric: str = 'avg_response_time_ms') -> pd.DataFrame:
        if df.empty:
            return pd.DataFrame()
        
        services = df['service'].unique()
        if len(services) < 2:
            return pd.DataFrame()
        
        pivot_df = df.pivot_table(
            index='timestamp',
            columns='service',
            values=metric,
            aggfunc='first'
        ).ffill().bfill()
        
        correlation_matrix = pivot_df.corr(method='pearson')
        return correlation_matrix

    def find_suspect_services(self, df: pd.DataFrame, anomaly_service: str,
                               anomaly_timestamp: pd.Timestamp,
                               time_window_minutes: int = None,
                               metric: str = 'avg_response_time_ms') -> List[Dict[str, Any]]:
        time_window_minutes = time_window_minutes or self.correlation_time_window_minutes
        if df.empty:
            return []
        
        window_start = anomaly_timestamp - pd.Timedelta(minutes=time_window_minutes)
        window_end = anomaly_timestamp + pd.Timedelta(minutes=time_window_minutes)
        
        window_df = df[
            (df['timestamp'] >= window_start) & 
            (df['timestamp'] <= window_end)
        ].copy()
        
        if window_df.empty or len(window_df['service'].unique()) < 2:
            return []
        
        corr_matrix = self.calculate_correlation_matrix(window_df, metric)
        
        if anomaly_service not in corr_matrix.columns:
            return []
        
        correlations = corr_matrix[anomaly_service].drop(anomaly_service)
        correlations = correlations.abs().sort_values(ascending=False)
        
        suspect_services = []
        for service, corr in correlations.head(self.top_suspect_count).items():
            if pd.isna(corr) or corr < self.correlation_threshold:
                continue
            
            service_df = window_df[window_df['service'] == service]
            service_anomalies = service_df[service_df.get('is_anomaly', False)]
            
            suspect_services.append({
                'service': service,
                'correlation': round(float(corr), 4),
                'correlation_direction': 'positive' if corr >= 0 else 'negative',
                'has_own_anomalies': len(service_anomalies) > 0,
                'own_anomaly_count': len(service_anomalies),
                'suspicion_level': 'high' if corr >= 0.8 else 'medium' if corr >= 0.6 else 'low'
            })
        
        return suspect_services

    def build_topology_graph(self, df: pd.DataFrame, 
                            anomaly_service: str = None,
                            metric: str = 'avg_response_time_ms') -> Dict[str, Any]:
        if df.empty:
            return {'nodes': [], 'edges': []}
        
        services = sorted(df['service'].unique().tolist())
        
        nodes = []
        for service in services:
            service_df = df[df['service'] == service]
            has_anomalies = service_df.get('is_anomaly', pd.Series([False])).any()
            anomaly_count = int(service_df.get('is_anomaly', pd.Series([False])).sum())
            avg_severity = float(service_df.get('anomaly_severity', pd.Series([0])).mean())
            
            nodes.append({
                'id': service,
                'name': service,
                'category': 'anomaly_source' if (has_anomalies and service == anomaly_service) 
                           else 'anomaly' if has_anomalies else 'normal',
                'anomaly_count': anomaly_count,
                'avg_severity': round(avg_severity, 2),
                'value': anomaly_count + 1
            })
        
        corr_matrix = self.calculate_correlation_matrix(df, metric)
        
        edges = []
        if not corr_matrix.empty:
            services_list = corr_matrix.columns.tolist()
            for i, svc1 in enumerate(services_list):
                for svc2 in services_list[i+1:]:
                    corr = corr_matrix.loc[svc1, svc2]
                    if pd.isna(corr) or abs(corr) < self.correlation_threshold:
                        continue
                    
                    edges.append({
                        'source': svc1,
                        'target': svc2,
                        'value': round(float(abs(corr)), 4),
                        'correlation': round(float(corr), 4),
                        'relationship': 'strong_correlation' if abs(corr) >= 0.8 
                                       else 'medium_correlation' if abs(corr) >= 0.6 
                                       else 'weak_correlation'
                    })
        
        edges.sort(key=lambda x: x['value'], reverse=True)
        
        return {
            'nodes': nodes,
            'edges': edges,
            'focus_service': anomaly_service,
            'service_count': len(nodes),
            'edge_count': len(edges)
        }

    def analyze_root_cause_with_correlation(self, df: pd.DataFrame, service: str = None) -> Dict[str, Any]:
        if df.empty:
            return {}
        
        basic_analysis = self.analyze_root_cause(df, service)
        
        if not basic_analysis.get('has_anomalies', False):
            return basic_analysis
        
        root_causes = basic_analysis.get('root_causes', [])
        if not root_causes:
            return basic_analysis
        
        first_anomaly = root_causes[0]
        anomaly_service = first_anomaly.get('service')
        anomaly_timestamp = pd.to_datetime(first_anomaly.get('timestamp'))
        
        suspect_services = self.find_suspect_services(
            df, anomaly_service, anomaly_timestamp
        )
        
        topology_graph = self.build_topology_graph(df, anomaly_service)
        
        basic_analysis['suspect_services'] = suspect_services
        basic_analysis['topology_graph'] = topology_graph
        basic_analysis['correlation_based_alert'] = {
            'alert_type': 'service_correlation_anomaly',
            'primary_anomaly_service': anomaly_service,
            'high_suspect_count': sum(1 for s in suspect_services if s['suspicion_level'] == 'high'),
            'medium_suspect_count': sum(1 for s in suspect_services if s['suspicion_level'] == 'medium'),
            'recommended_investigation_order': [
                s['service'] for s in suspect_services if s['suspicion_level'] == 'high'
            ] + [
                s['service'] for s in suspect_services if s['suspicion_level'] == 'medium'
            ] + [
                s['service'] for s in suspect_services if s['suspicion_level'] == 'low'
            ]
        }
        
        return basic_analysis

def detect_anomalies(metrics_df: pd.DataFrame) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    detector = AnomalyDetector()
    result_df = detector.detect_combined(metrics_df)
    analysis = detector.analyze_root_cause_with_correlation(result_df)
    return result_df, analysis

def main():
    from data_collector import LogGenerator
    from data_processor import LogAggregator
    
    generator = LogGenerator()
    logs = generator.generate_batch(5000)
    
    aggregator = LogAggregator()
    metrics = aggregator.aggregate_stream(logs)
    
    print(f"聚合指标共 {len(metrics)} 行")
    
    detector = AnomalyDetector()
    result = detector.detect_combined(metrics)
    
    print("\n异常检测结果前10行:")
    pd.set_option('display.max_columns', None)
    pd.set_option('display.width', 250)
    print(result.head(10))
    
    anomalies = detector.get_anomalies(result)
    print(f"\n检测到 {len(anomalies)} 个异常点")
    
    if not anomalies.empty:
        print("\n异常详情:")
        print(anomalies[['timestamp', 'service', 'avg_response_time_ms', 'error_rate', 
                        'is_anomaly_z', 'is_anomaly_if', 'anomaly_severity']])
    
    for service in Config.SERVICES:
        analysis = detector.analyze_root_cause(result, service)
        if analysis['has_anomalies']:
            print(f"\n{service} 根因分析:")
            print(f"  异常数量: {analysis['anomaly_count']}/{analysis['total_count']} ({analysis['anomaly_percentage']:.2f}%)")
            if analysis['root_causes']:
                print(f"  首个异常原因: {analysis['root_causes'][0]}")

if __name__ == "__main__":
    main()

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import List, Optional, Dict, Any
from datetime import datetime, timedelta, timezone
import pandas as pd
import uvicorn

from config import Config
from influxdb_writer import get_storage_client
from anomaly_detector import AnomalyDetector

app = FastAPI(
    title="多源异构日志异常检测与根因分析系统 API",
    description="提供日志指标查询、异常检测和根因分析的REST API接口",
    version="1.0.0"
)

storage = None
detector = AnomalyDetector()

class MetricsResponse(BaseModel):
    timestamp: str
    service: str
    avg_response_time_ms: Optional[float]
    error_rate: Optional[float]
    request_count: Optional[int]
    is_anomaly: Optional[bool]
    anomaly_severity: Optional[int]
    p95_response_time_ms: Optional[float]
    p99_response_time_ms: Optional[float]

class AnomalyResponse(BaseModel):
    timestamp: str
    service: str
    avg_response_time_ms: float
    error_rate: float
    request_count: int
    anomaly_severity: int
    detection_method: str
    root_causes: List[Dict[str, Any]]

class SuspectService(BaseModel):
    service: str
    correlation: float
    correlation_direction: str
    has_own_anomalies: bool
    own_anomaly_count: int
    suspicion_level: str

class TopologyNode(BaseModel):
    id: str
    name: str
    category: str
    anomaly_count: int
    avg_severity: float
    value: int

class TopologyEdge(BaseModel):
    source: str
    target: str
    value: float
    correlation: float
    relationship: str

class TopologyGraph(BaseModel):
    nodes: List[TopologyNode]
    edges: List[TopologyEdge]
    focus_service: Optional[str]
    service_count: int
    edge_count: int

class CorrelationAlert(BaseModel):
    alert_type: str
    primary_anomaly_service: str
    high_suspect_count: int
    medium_suspect_count: int
    recommended_investigation_order: List[str]

class RootCauseAnalysisResponse(BaseModel):
    service: str
    has_anomalies: bool
    anomaly_count: int
    total_count: int
    anomaly_percentage: float
    root_causes: List[Dict[str, Any]]
    suspect_services: Optional[List[SuspectService]]
    topology_graph: Optional[TopologyGraph]
    correlation_based_alert: Optional[CorrelationAlert]

class ServiceStatsResponse(BaseModel):
    service: str
    total_requests: int
    avg_response_time_ms: float
    total_errors: int
    error_rate: float
    anomaly_count: int

@app.on_event("startup")
async def startup_event():
    global storage
    storage = get_storage_client(use_influxdb=True)
    print("API服务已启动")

@app.on_event("shutdown")
async def shutdown_event():
    if storage and hasattr(storage, 'disconnect'):
        storage.disconnect()
    print("API服务已关闭")

@app.get("/", tags=["健康检查"])
async def root():
    return {
        "status": "running",
        "service": "多源异构日志异常检测与根因分析系统",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }

@app.get("/health", tags=["健康检查"])
async def health_check():
    return {"status": "healthy"}

@app.get("/api/services", tags=["服务管理"], response_model=List[str])
async def get_services():
    services = storage.get_service_list()
    return services

@app.get("/api/metrics", tags=["指标查询"], response_model=List[MetricsResponse])
async def get_metrics(
    service: Optional[str] = Query(None, description="服务名称，不填则查询所有服务"),
    start_time: Optional[str] = Query("-1h", description="开始时间，支持相对时间如-1h、-24h或绝对时间ISO格式"),
    end_time: Optional[str] = Query(None, description="结束时间"),
    limit: int = Query(1000, ge=1, le=10000, description="返回数据条数限制")
):
    df = storage.query_metrics(
        service=service,
        start_time=start_time,
        end_time=end_time
    )
    
    if df.empty:
        return []
    
    df = df.tail(limit)
    
    result = []
    for _, row in df.iterrows():
        result.append(MetricsResponse(
            timestamp=row['timestamp'].isoformat() if hasattr(row['timestamp'], 'isoformat') else str(row['timestamp']),
            service=row.get('service', ''),
            avg_response_time_ms=row.get('avg_response_time_ms'),
            error_rate=row.get('error_rate'),
            request_count=int(row.get('request_count', 0)) if pd.notna(row.get('request_count')) else None,
            is_anomaly=bool(row.get('is_anomaly', False)) if pd.notna(row.get('is_anomaly')) else None,
            anomaly_severity=int(row.get('anomaly_severity', 0)) if pd.notna(row.get('anomaly_severity')) else None,
            p95_response_time_ms=row.get('p95_response_time_ms'),
            p99_response_time_ms=row.get('p99_response_time_ms')
        ))
    
    return result

@app.get("/api/anomalies", tags=["异常检测"], response_model=List[AnomalyResponse])
async def get_anomalies(
    service: Optional[str] = Query(None, description="服务名称，不填则查询所有服务"),
    start_time: str = Query("-24h", description="开始时间"),
    min_severity: int = Query(1, ge=0, le=9, description="最小异常严重程度"),
    limit: int = Query(100, ge=1, le=1000, description="返回数据条数限制")
):
    df = storage.query_anomalies(
        service=service,
        start_time=start_time,
        min_severity=min_severity
    )
    
    if df.empty:
        return []
    
    df = detector.detect_z_score(df)
    df = detector.detect_isolation_forest(df, retrain=False)
    df['is_anomaly'] = True
    
    analysis = detector.analyze_root_cause(df, service)
    
    result = []
    for rc in analysis.get('root_causes', [])[:limit]:
        result.append(AnomalyResponse(
            timestamp=rc['timestamp'],
            service=rc['service'],
            avg_response_time_ms=next((c['value'] for c in rc['causes'] if c['metric'] == 'avg_response_time_ms'), 0),
            error_rate=next((c['value'] for c in rc['causes'] if c['metric'] == 'error_rate'), 0),
            request_count=0,
            anomaly_severity=rc['severity'],
            detection_method=rc['detection_method'],
            root_causes=rc['causes']
        ))
    
    return result

@app.get("/api/root-cause/{service}", tags=["根因分析"], response_model=RootCauseAnalysisResponse)
async def get_root_cause_analysis(
    service: str,
    start_time: str = Query("-24h", description="分析时间范围开始"),
    end_time: Optional[str] = Query(None, description="分析时间范围结束")
):
    df = storage.query_metrics(
        start_time=start_time,
        end_time=end_time
    )
    
    if df.empty:
        raise HTTPException(status_code=404, detail=f"未找到数据")
    
    if service not in df['service'].unique():
        raise HTTPException(status_code=404, detail=f"未找到服务 {service} 的数据")
    
    df = detector.detect_combined(df)
    analysis = detector.analyze_root_cause_with_correlation(df, service)
    
    return RootCauseAnalysisResponse(**analysis)

@app.get("/api/stats/{service}", tags=["统计信息"], response_model=ServiceStatsResponse)
async def get_service_stats(
    service: str,
    start_time: str = Query("-24h", description="统计时间范围开始")
):
    df = storage.query_metrics(
        service=service,
        start_time=start_time
    )
    
    if df.empty:
        raise HTTPException(status_code=404, detail=f"未找到服务 {service} 的数据")
    
    total_requests = int(df['request_count'].sum())
    avg_response_time = float(df['avg_response_time_ms'].mean())
    total_errors = int((df['request_count'] * df['error_rate']).sum())
    error_rate = total_errors / total_requests if total_requests > 0 else 0
    anomaly_count = int(df.get('is_anomaly', pd.Series([False])).sum())
    
    return ServiceStatsResponse(
        service=service,
        total_requests=total_requests,
        avg_response_time_ms=round(avg_response_time, 2),
        total_errors=total_errors,
        error_rate=round(error_rate, 4),
        anomaly_count=anomaly_count
    )

@app.get("/api/stats/summary", tags=["统计信息"])
async def get_overall_stats(
    start_time: str = Query("-24h", description="统计时间范围开始")
):
    services = storage.get_service_list()
    if not services:
        return {"message": "没有数据"}
    
    stats_list = []
    for service in services:
        df = storage.query_metrics(service=service, start_time=start_time)
        if not df.empty:
            total_requests = int(df['request_count'].sum())
            avg_response_time = float(df['avg_response_time_ms'].mean())
            total_errors = int((df['request_count'] * df['error_rate']).sum())
            error_rate = total_errors / total_requests if total_requests > 0 else 0
            anomaly_count = int(df.get('is_anomaly', pd.Series([False])).sum())
            
            stats_list.append({
                "service": service,
                "total_requests": total_requests,
                "avg_response_time_ms": round(avg_response_time, 2),
                "total_errors": total_errors,
                "error_rate": round(error_rate, 4),
                "anomaly_count": anomaly_count
            })
    
    total_requests_all = sum(s['total_requests'] for s in stats_list)
    total_errors_all = sum(s['total_errors'] for s in stats_list)
    total_anomalies_all = sum(s['anomaly_count'] for s in stats_list)
    avg_response_all = sum(s['avg_response_time_ms'] * s['total_requests'] for s in stats_list) / total_requests_all if total_requests_all > 0 else 0
    
    return {
        "period_start": start_time,
        "total_services": len(services),
        "total_requests": total_requests_all,
        "total_errors": total_errors_all,
        "overall_error_rate": round(total_errors_all / total_requests_all, 4) if total_requests_all > 0 else 0,
        "overall_avg_response_time_ms": round(avg_response_all, 2),
        "total_anomalies": total_anomalies_all,
        "services": stats_list
    }

@app.get("/api/topology", tags=["关联分析"], response_model=TopologyGraph)
async def get_service_topology(
    start_time: str = Query("-24h", description="分析时间范围开始"),
    end_time: Optional[str] = Query(None, description="分析时间范围结束"),
    focus_service: Optional[str] = Query(None, description="聚焦的异常服务"),
    metric: str = Query("avg_response_time_ms", description="用于计算相关性的指标")
):
    df = storage.query_metrics(
        start_time=start_time,
        end_time=end_time
    )
    
    if df.empty:
        raise HTTPException(status_code=404, detail="未找到数据")
    
    df = detector.detect_combined(df)
    topology = detector.build_topology_graph(df, focus_service, metric)
    
    return TopologyGraph(**topology)

@app.get("/api/correlation/matrix", tags=["关联分析"])
async def get_correlation_matrix(
    start_time: str = Query("-24h", description="分析时间范围开始"),
    end_time: Optional[str] = Query(None, description="分析时间范围结束"),
    metric: str = Query("avg_response_time_ms", description="用于计算相关性的指标")
):
    df = storage.query_metrics(
        start_time=start_time,
        end_time=end_time
    )
    
    if df.empty:
        raise HTTPException(status_code=404, detail="未找到数据")
    
    corr_matrix = detector.calculate_correlation_matrix(df, metric)
    
    if corr_matrix.empty:
        raise HTTPException(status_code=404, detail="无法计算相关性矩阵（服务数量不足）")
    
    return {
        "metric": metric,
        "services": corr_matrix.columns.tolist(),
        "correlation_matrix": corr_matrix.to_dict()
    }

@app.get("/api/suspects/{anomaly_service}", tags=["关联分析"])
async def get_suspect_services(
    anomaly_service: str,
    anomaly_timestamp: str = Query(..., description="异常发生时间戳（ISO格式）"),
    time_window_minutes: int = Query(10, description="关联分析时间窗口（分钟）"),
    start_time: str = Query("-24h", description="整体数据查询时间范围开始"),
    end_time: Optional[str] = Query(None, description="整体数据查询时间范围结束")
):
    df = storage.query_metrics(
        start_time=start_time,
        end_time=end_time
    )
    
    if df.empty:
        raise HTTPException(status_code=404, detail="未找到数据")
    
    if anomaly_service not in df['service'].unique():
        raise HTTPException(status_code=404, detail=f"未找到服务 {anomaly_service} 的数据")
    
    try:
        anomaly_ts = pd.to_datetime(anomaly_timestamp)
    except Exception:
        raise HTTPException(status_code=400, detail="无效的时间戳格式")
    
    df = detector.detect_combined(df)
    suspects = detector.find_suspect_services(
        df, anomaly_service, anomaly_ts, time_window_minutes
    )
    
    return {
        "anomaly_service": anomaly_service,
        "anomaly_timestamp": anomaly_timestamp,
        "time_window_minutes": time_window_minutes,
        "suspect_count": len(suspects),
        "suspect_services": suspects
    }

@app.post("/api/detect", tags=["异常检测"])
async def detect_anomalies_endpoint(data: Dict[str, Any]):
    if 'metrics' not in data:
        raise HTTPException(status_code=400, detail="请求必须包含 'metrics' 字段")
    
    df = pd.DataFrame(data['metrics'])
    
    if 'timestamp' in df.columns:
        df['timestamp'] = pd.to_datetime(df['timestamp'])
    
    result_df = detector.detect_combined(df)
    analysis = detector.analyze_root_cause(result_df)
    
    return {
        "anomaly_count": analysis.get('anomaly_count', 0),
        "has_anomalies": analysis.get('has_anomalies', False),
        "root_causes": analysis.get('root_causes', []),
        "detailed_metrics": result_df.to_dict('records')
    }

@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    return JSONResponse(
        status_code=500,
        content={
            "error": "服务器内部错误",
            "detail": str(exc),
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
    )

def run_api():
    uvicorn.run(
        app,
        host=Config.API_HOST,
        port=Config.API_PORT,
        log_level="info"
    )

if __name__ == "__main__":
    run_api()

import os

class Config:
    INFLUXDB_URL = os.getenv("INFLUXDB_URL", "http://localhost:8086")
    INFLUXDB_TOKEN = os.getenv("INFLUXDB_TOKEN", "my-token")
    INFLUXDB_ORG = os.getenv("INFLUXDB_ORG", "my-org")
    INFLUXDB_BUCKET = os.getenv("INFLUXDB_BUCKET", "logs")
    
    SERVICES = [
        "user-service",
        "order-service",
        "payment-service",
        "inventory-service",
        "notification-service"
    ]
    
    Z_SCORE_THRESHOLD = 3.0
    MODIFIED_Z_SCORE_THRESHOLD = 3.5
    SLIDING_WINDOW_SIZE = 30
    ISOLATION_FOREST_CONTAMINATION = 0.05
    
    CORRELATION_THRESHOLD = 0.5
    TOP_SUSPECT_COUNT = 3
    CORRELATION_TIME_WINDOW_MINUTES = 10
    
    LOG_GENERATION_INTERVAL = 0.1
    AGGREGATION_WINDOW = "1min"
    
    API_HOST = "0.0.0.0"
    API_PORT = 8000

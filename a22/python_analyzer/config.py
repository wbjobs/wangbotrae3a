import os
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    zmq_xsub_endpoint: str = "tcp://localhost:5556"
    zmq_topic_prefix: str = "plc."
    zmq_rcvhwm: int = 1000
    zmq_sndhwm: int = 1000
    zmq_linger: int = 100
    zmq_backlog_limit: int = 500
    zmq_discard_threshold: int = 100000
    zmq_tcp_keepalive: int = 1
    zmq_tcp_keepalive_idle: int = 300
    zmq_tcp_keepalive_intvl: int = 60

    batch_max_size: int = 10000
    batch_max_latency_ms: float = 100.0
    batch_use_numba: bool = True
    batch_max_consecutive_errors: int = 10

    heartbeat_topic_prefix: str = "heartbeat."
    heartbeat_max_age_ms: int = 5000
    heartbeat_check_interval_ms: int = 1000

    postgres_host: str = os.getenv("POSTGRES_HOST", "localhost")
    postgres_port: int = int(os.getenv("POSTGRES_PORT", "5432"))
    postgres_user: str = os.getenv("POSTGRES_USER", "industrial")
    postgres_password: str = os.getenv("POSTGRES_PASSWORD", "industrial")
    postgres_db: str = os.getenv("POSTGRES_DB", "plc_analytics")

    anomaly_window_size: int = 100
    anomaly_sigma_threshold: float = 3.0
    anomaly_min_samples: int = 10

    api_host: str = "0.0.0.0"
    api_port: int = 8000

    @property
    def postgres_dsn(self) -> str:
        return (
            f"postgresql+asyncpg://{self.postgres_user}:{self.postgres_password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    class Config:
        env_prefix = "PLC_"


settings = Settings()

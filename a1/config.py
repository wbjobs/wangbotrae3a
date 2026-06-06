import os

REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
REDIS_PORT = int(os.getenv("REDIS_PORT", 6379))
REDIS_DB = int(os.getenv("REDIS_DB", 0))
REDIS_PASSWORD = os.getenv("REDIS_PASSWORD", None)

HOT_DATA_TTL_DAYS = int(os.getenv("HOT_DATA_TTL_DAYS", 7))
COLD_STORAGE_DIR = os.getenv("COLD_STORAGE_DIR", os.path.join(os.path.dirname(__file__), "cold_storage"))
PARQUET_COMPRESSION = os.getenv("PARQUET_COMPRESSION", "snappy")

ARCHIVE_INTERVAL_SECONDS = int(os.getenv("ARCHIVE_INTERVAL_SECONDS", 300))
ARCHIVE_BATCH_SIZE = int(os.getenv("ARCHIVE_BATCH_SIZE", 10000))

API_HOST = os.getenv("API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("API_PORT", 8000))

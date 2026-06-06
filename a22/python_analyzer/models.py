from sqlalchemy import Column, String, Float, BigInteger, Text, DateTime
from sqlalchemy.sql import func
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.dialects.postgresql import insert

Base = declarative_base()


class AlertEvent(Base):
    __tablename__ = "alert_events"

    alert_id = Column(String(64), primary_key=True)
    plc_id = Column(String(64), nullable=False, index=True)
    tag_name = Column(String(128), nullable=False, index=True)
    data_type = Column(String(32), nullable=True)
    observed_value = Column(Float, nullable=False)
    mean = Column(Float, nullable=False)
    stddev = Column(Float, nullable=False)
    sigma_level = Column(Float, nullable=False)
    window_size = Column(BigInteger, nullable=False)
    event_timestamp_ns = Column(BigInteger, nullable=False)
    severity = Column(String(16), nullable=False)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class PlcDataSnapshot(Base):
    __tablename__ = "plc_data_snapshots"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    plc_id = Column(String(64), nullable=False, index=True)
    tag_name = Column(String(128), nullable=False, index=True)
    numeric_value = Column(Float, nullable=True)
    quality = Column(String(16), nullable=True)
    timestamp_ns = Column(BigInteger, nullable=False)
    ingested_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

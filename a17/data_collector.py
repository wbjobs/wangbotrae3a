import json
import random
import time
from datetime import datetime, timezone
from typing import Generator, Dict, Any
from config import Config

class LogGenerator:
    def __init__(self, services: list = None):
        self.services = services or Config.SERVICES
        self.normal_response_time_ranges = {
            "user-service": (50, 200),
            "order-service": (100, 300),
            "payment-service": (200, 500),
            "inventory-service": (80, 250),
            "notification-service": (30, 150)
        }
        self.error_rate_base = {s: random.uniform(0.01, 0.03) for s in self.services}
        self.anomaly_service = None
        self.anomaly_start_time = None
        self.anomaly_duration = 0

    def _inject_anomaly(self, service: str) -> bool:
        current_time = time.time()
        
        if self.anomaly_service is None and random.random() < 0.02:
            self.anomaly_service = random.choice(self.services)
            self.anomaly_start_time = current_time
            self.anomaly_duration = random.randint(30, 120)
            return service == self.anomaly_service
        
        if self.anomaly_service is not None:
            if current_time - self.anomaly_start_time > self.anomaly_duration:
                self.anomaly_service = None
                self.anomaly_start_time = None
                self.anomaly_duration = 0
            elif service == self.anomaly_service:
                return True
        
        return False

    def generate_log(self) -> Dict[str, Any]:
        service = random.choice(self.services)
        is_anomaly = self._inject_anomaly(service)
        
        if is_anomaly:
            response_time = random.randint(1000, 5000)
            is_error = random.random() < 0.4
        else:
            min_rt, max_rt = self.normal_response_time_ranges.get(service, (50, 300))
            response_time = random.randint(min_rt, max_rt)
            is_error = random.random() < self.error_rate_base.get(service, 0.02)
        
        log = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "service": service,
            "response_time_ms": response_time,
            "status_code": random.choice([200, 201, 204]) if not is_error else random.choice([400, 404, 500, 502, 503]),
            "is_error": is_error,
            "trace_id": f"trace-{random.randint(100000, 999999)}",
            "user_id": f"user-{random.randint(1, 1000)}"
        }
        
        return log

    def generate_stream(self, interval: float = None) -> Generator[Dict[str, Any], None, None]:
        interval = interval or Config.LOG_GENERATION_INTERVAL
        while True:
            yield self.generate_log()
            time.sleep(interval)

    def generate_batch(self, count: int) -> list:
        return [self.generate_log() for _ in range(count)]

    def to_json(self, log: Dict[str, Any]) -> str:
        return json.dumps(log, ensure_ascii=False)

def main():
    generator = LogGenerator()
    print("开始生成日志流... (按 Ctrl+C 停止)")
    try:
        for log in generator.generate_stream():
            print(generator.to_json(log))
    except KeyboardInterrupt:
        print("\n日志生成已停止")

if __name__ == "__main__":
    main()

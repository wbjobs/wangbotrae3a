#!/usr/bin/env python3
import random
import time
from datetime import datetime
import os

LOG_FILE = "access.log"
STATUS_CODES = [200, 200, 200, 200, 200, 200, 404, 500, 500]
PATHS = [
    "/index.html", "/api/users", "/api/orders", "/static/css/style.css",
    "/static/js/app.js", "/api/products", "/search", "/login", "/logout",
    "/api/data", "/dashboard", "/profile", "/settings"
]
USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 14_7_1 like Mac OS X) AppleWebKit/605.1.15",
    "Mozilla/5.0 (Android 11; Mobile; rv:91.0) Gecko/91.0 Firefox/91.0"
]
IPS = [
    "192.168.1.{}".format(random.randint(1, 254)) for _ in range(50)
]

def generate_log_line():
    ip = random.choice(IPS)
    time_str = datetime.now().strftime("%d/%b/%Y:%H:%M:%S %z")
    method = random.choice(["GET", "POST", "GET", "GET", "PUT", "DELETE"])
    path = random.choice(PATHS)
    status = random.choice(STATUS_CODES)
    bytes_sent = random.randint(100, 5000)
    user_agent = random.choice(USER_AGENTS)
    
    return f'{ip} - - [{time_str}] "{method} {path} HTTP/1.1" {status} {bytes_sent} "-" "{user_agent}"\n'

def generate_anomaly_logs():
    logs = []
    for _ in range(random.randint(50, 100)):
        ip = random.choice(IPS)
        time_str = datetime.now().strftime("%d/%b/%Y:%H:%M:%S %z")
        path = random.choice(PATHS)
        logs.append(f'{ip} - - [{time_str}] "GET {path} HTTP/1.1" 500 123 "-" "Mozilla/5.0"\n')
    return logs

def main():
    print(f"开始生成日志到 {LOG_FILE}... (按 Ctrl+C 停止)")
    
    if os.path.exists(LOG_FILE):
        os.remove(LOG_FILE)
    
    anomaly_counter = 0
    while True:
        try:
            logs_count = random.randint(100, 500)
            
            anomaly_counter += 1
            if anomaly_counter % 30 == 0 and random.random() < 0.3:
                print("生成异常流量...")
                logs = generate_anomaly_logs()
                logs_count += len(logs)
            else:
                logs = []
            
            with open(LOG_FILE, "a", encoding="utf-8") as f:
                for _ in range(logs_count):
                    f.write(generate_log_line())
                for log in logs:
                    f.write(log)
            
            print(f"[{datetime.now().strftime('%H:%M:%S')}] 生成了 {logs_count} 条日志")
            time.sleep(1)
            
        except KeyboardInterrupt:
            print("\n停止生成日志")
            break
        except Exception as e:
            print(f"错误: {e}")
            time.sleep(1)

if __name__ == "__main__":
    main()

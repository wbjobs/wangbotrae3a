#!/bin/bash
set -e

echo "============================================"
echo "  启动开发环境"
echo "============================================"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo ""
echo "启动 SFU 服务器 (端口 8080)..."
cd "$ROOT_DIR/sfu_server"
if [ ! -d "node_modules" ]; then
    npm install
fi
npm start &
SFU_PID=$!

sleep 2

echo ""
echo "启动 Web 客户端 (端口 3000)..."
cd "$ROOT_DIR/web_client"
if [ ! -d "node_modules" ]; then
    npm install
fi
npm run dev &
WEB_PID=$!

echo ""
echo "============================================"
echo "  开发环境已启动！"
echo "============================================"
echo ""
echo "SFU 服务器: http://localhost:8080"
echo "Web 控制台: http://localhost:3000"
echo ""
echo "按 Ctrl+C 停止所有服务"

cleanup() {
    echo ""
    echo "正在停止服务..."
    kill $SFU_PID 2>/dev/null || true
    kill $WEB_PID 2>/dev/null || true
    wait 2>/dev/null
    echo "所有服务已停止"
    exit 0
}

trap cleanup SIGINT SIGTERM

wait

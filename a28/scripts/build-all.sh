#!/bin/bash
set -e

echo "============================================"
echo "  远程机器人遥操作系统 - 完整构建脚本"
echo "============================================"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo ""
echo "[1/3] 构建 SFU 服务器..."
cd "$ROOT_DIR/sfu_server"
npm install
echo "✓ SFU 服务器依赖安装完成"

echo ""
echo "[2/3] 构建 Web 客户端..."
cd "$ROOT_DIR/web_client"
npm install
npm run build
echo "✓ Web 客户端构建完成"

echo ""
echo "[3/3] 构建 ROS2 工作空间..."
cd "$ROOT_DIR/ros2_ws"

if [ -f /opt/ros/humble/setup.bash ]; then
    source /opt/ros/humble/setup.bash
    colcon build --symlink-install --cmake-args -DCMAKE_BUILD_TYPE=Release
    echo "✓ ROS2 工作空间构建完成"
else
    echo "⚠  未检测到 ROS2 Humble 环境，跳过 ROS2 构建"
fi

echo ""
echo "============================================"
echo "  构建完成！"
echo "============================================"
echo ""
echo "启动命令："
echo "  SFU 服务器: cd sfu_server && npm start"
echo "  Web 客户端: cd web_client && npm run dev"
echo "  ROS2 节点:  ros2 launch robot_teleop robot_teleop.launch.py"
echo ""
echo "或使用 Docker: docker-compose up -d"

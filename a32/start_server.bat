@echo off
echo 正在启动盲超分辨率API服务...

if not exist "models" (
    mkdir models
    echo 已创建 models 目录，请将预训练模型放入此目录。
)

if not exist ".env" (
    echo 未找到 .env 文件，使用默认配置。
)

python -m uvicorn main:app --host 0.0.0.0 --port 8000

pause

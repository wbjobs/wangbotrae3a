@echo off
echo ========================================
echo Differentiable Rendering Material Estimation Service
echo ========================================
echo.

echo Starting Redis...
start "Redis" cmd /k "redis-server"

timeout /t 3 /nobreak > nul

echo.
echo Starting Celery Worker...
start "Celery Worker" cmd /k "%~dp0start_celery.bat"

timeout /t 2 /nobreak > nul

echo.
echo Starting FastAPI Backend...
start "FastAPI Backend" cmd /k "%~dp0start_backend.bat"

timeout /t 2 /nobreak > nul

echo.
echo Starting Frontend...
start "Frontend" cmd /k "%~dp0start_frontend.bat"

echo.
echo ========================================
echo All services started!
echo Backend: http://localhost:8000
echo Frontend: http://localhost:5173
echo ========================================
pause

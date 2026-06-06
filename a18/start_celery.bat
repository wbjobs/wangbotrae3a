@echo off
echo Starting Celery Worker...
cd /d "%~dp0"
celery -A backend.celery_app.celery_app worker --loglevel=info --pool=solo
pause

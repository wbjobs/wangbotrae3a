@echo off
set PROTOC=protoc
set PROTO_DIR=%~dp0
set CPP_OUT=%PROTO_DIR%..\cpp_collector\generated
set PY_OUT=%PROTO_DIR%..\python_analyzer\generated

if not exist "%CPP_OUT%" mkdir "%CPP_OUT%"
if not exist "%PY_OUT%" mkdir "%PY_OUT%"

%PROTOC% --proto_path=%PROTO_DIR% ^
  --cpp_out=%CPP_OUT% ^
  --python_out=%PY_OUT% ^
  %PROTO_DIR%plc_data.proto

echo Proto generation complete.

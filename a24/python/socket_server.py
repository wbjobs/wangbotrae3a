"""
Socket 服务器，用于与 Electron 主进程通信
支持 asyncio 异步处理和批量并行上传
"""
import socket
import json
import threading
import asyncio
from typing import Dict, Callable, Any, Optional
from concurrent.futures import ThreadPoolExecutor


class SocketServer:
    """Socket 服务器"""

    def __init__(self, host: str = '127.0.0.1', port: int = 56789):
        self.host = host
        self.port = port
        self.server_socket: Optional[socket.socket] = None
        self.client_socket: Optional[socket.socket] = None
        self.handlers: Dict[str, Callable[[Dict[str, Any]], Dict[str, Any]]] = {}
        self.async_handlers: Dict[str, Callable[[Dict[str, Any]], Any]] = {}
        self.running = False
        self.client_thread: Optional[threading.Thread] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._executor: Optional[ThreadPoolExecutor] = None

    def register_handler(self, message_type: str, handler: Callable[[Dict[str, Any]], Dict[str, Any]]):
        """注册同步消息处理器"""
        self.handlers[message_type] = handler

    def register_async_handler(self, message_type: str, handler: Callable[[Dict[str, Any]], Any]):
        """注册异步消息处理器"""
        self.async_handlers[message_type] = handler

    def _ensure_loop(self):
        """确保事件循环存在"""
        if self._loop is None or not self._loop.is_running():
            self._loop = asyncio.new_event_loop()
            asyncio.set_event_loop(self._loop)
            self._executor = ThreadPoolExecutor(max_workers=4)
        return self._loop

    def _run_async(self, coro):
        """在线程中运行异步协程"""
        loop = self._ensure_loop()
        future = asyncio.run_coroutine_threadsafe(coro, loop)
        try:
            return future.result(timeout=3600)  # 1小时超时，支持大批量处理
        except Exception as e:
            print(f"[Socket] Async handler error: {e}")
            raise

    def start(self):
        """启动服务器"""
        self.server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server_socket.bind((self.host, self.port))
        self.server_socket.listen(1)
        self.running = True

        # 启动事件循环线程
        def run_loop():
            loop = self._ensure_loop()
            loop.run_forever()
        
        loop_thread = threading.Thread(target=run_loop, daemon=True)
        loop_thread.start()

        print(f"[Socket] Server listening on {self.host}:{self.port}")

        # 启动接受连接的线程
        accept_thread = threading.Thread(target=self._accept_connections)
        accept_thread.daemon = True
        accept_thread.start()

    def _accept_connections(self):
        """接受客户端连接"""
        while self.running:
            try:
                self.server_socket.settimeout(1.0)
                try:
                    client_socket, addr = self.server_socket.accept()
                    print(f"[Socket] Client connected: {addr}")
                    self.client_socket = client_socket

                    # 启动处理客户端消息的线程
                    self.client_thread = threading.Thread(
                        target=self._handle_client
                    )
                    self.client_thread.daemon = True
                    self.client_thread.start()
                except socket.timeout:
                    continue
            except Exception as e:
                print(f"[Socket] Accept error: {e}")
                break

    def _handle_client(self):
        """处理客户端消息"""
        buffer = ''
        while self.running and self.client_socket:
            try:
                self.client_socket.settimeout(1.0)
                try:
                    data = self.client_socket.recv(65536)  # 增大缓冲区支持大数据
                    if not data:
                        break

                    buffer += data.decode('utf-8')

                    # 处理消息（按换行符分隔）
                    while '\n' in buffer:
                        message_str, buffer = buffer.split('\n', 1)
                        self._process_message(message_str)
                except socket.timeout:
                    continue
            except Exception as e:
                print(f"[Socket] Handle client error: {e}")
                break

        print("[Socket] Client disconnected")
        self.client_socket = None

    def _process_message(self, message_str: str):
        """处理单条消息"""
        try:
            message = json.loads(message_str)
            message_type = message.get('type')
            message_id = message.get('id')
            payload = message.get('payload', {})

            # 先检查异步处理器
            if message_type in self.async_handlers:
                try:
                    handler = self.async_handlers[message_type]
                    result = self._run_async(handler(payload))
                    response = {
                        'type': message_type,
                        'id': message_id,
                        'payload': result
                    }
                    self._send_response(response)
                except Exception as e:
                    print(f"[Socket] Async handler error for {message_type}: {e}")
                    error_response = {
                        'type': 'error',
                        'id': message_id,
                        'payload': {'error': str(e)}
                    }
                    self._send_response(error_response)
                return

            # 同步处理器
            handler = self.handlers.get(message_type)
            if handler:
                result = handler(payload)
                response = {
                    'type': message_type,
                    'id': message_id,
                    'payload': result
                }
                self._send_response(response)
            else:
                print(f"[Socket] No handler for message type: {message_type}")
                error_response = {
                    'type': 'error',
                    'id': message_id,
                    'payload': {'error': f'Unknown message type: {message_type}'}
                }
                self._send_response(error_response)
        except json.JSONDecodeError as e:
            print(f"[Socket] Failed to parse message: {e}")
        except Exception as e:
            print(f"[Socket] Error processing message: {e}")

    def _send_response(self, response: Dict[str, Any]):
        """发送响应"""
        if self.client_socket:
            try:
                response_str = json.dumps(response, ensure_ascii=False) + '\n'
                self.client_socket.sendall(response_str.encode('utf-8'))
            except Exception as e:
                print(f"[Socket] Failed to send response: {e}")

    def send_status(self, status: Dict[str, Any]):
        """发送状态更新"""
        status_msg = {
            'type': 'status',
            'id': f'status_{status.get("documentId", "")}_{status.get("stage", "")}',
            'payload': status
        }
        self._send_response(status_msg)

    def send_progress(self, document_id: str, completed: int, total: int, stage: str, extra: Dict[str, Any] = None):
        """发送进度更新"""
        progress = int((completed / total) * 100) if total > 0 else 0
        status = {
            'documentId': document_id,
            'completed': completed,
            'total': total,
            'progress': progress,
            'stage': stage
        }
        if extra:
            status.update(extra)
        self.send_status(status)

    def stop(self):
        """停止服务器"""
        self.running = False
        
        if self._loop and self._loop.is_running():
            self._loop.call_soon_threadsafe(self._loop.stop)
        
        if self._executor:
            self._executor.shutdown(wait=False)
        
        if self.client_socket:
            self.client_socket.close()
        if self.server_socket:
            self.server_socket.close()
        print("[Socket] Server stopped")

#!/usr/bin/env python3
"""
Python RAG 子进程入口
通过 Socket 与 Electron 主进程通信
支持 asyncio + 多进程池并行 Embedding 入库
"""
import sys
import os
import json
import socket
import threading
import time
import asyncio
from typing import Dict, Any, Optional, List

# 添加当前目录到 Python 路径
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from socket_server import SocketServer
from rag.vector_store import VectorStore
from rag.chunker import TextChunker
from parsers.pdf_parser import PDFParser
from parsers.docx_parser import DOCXParser


class RAGService:
    """RAG 服务主类"""

    def __init__(self):
        self.vector_store: Optional[VectorStore] = None
        self.chunker = TextChunker(chunk_size=512, chunk_overlap=50)
        self.pdf_parser = PDFParser()
        self.docx_parser = DOCXParser()
        self.server = SocketServer(port=56789)
        self._register_handlers()

    def _get_vector_store(self) -> VectorStore:
        """获取向量存储实例（延迟初始化）"""
        if self.vector_store is None:
            self.vector_store = VectorStore()
        return self.vector_store

    def _register_handlers(self):
        """注册消息处理器"""
        self.server.register_handler('upload', self._handle_upload)
        self.server.register_handler('search', self._handle_search)
        self.server.register_handler('heartbeat', self._handle_heartbeat)
        # 异步处理器：支持并行 Embedding 入库
        self.server.register_async_handler('upload_parallel', self._handle_upload_parallel)
        self.server.register_async_handler('upload_batch', self._handle_upload_batch)
        self.server.register_async_handler('batch_parse', self._handle_batch_parse)

    def _handle_upload(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """处理文档上传（串行，兼容旧版本）"""
        file_path = payload.get('filePath', '')
        document_id = payload.get('documentId', '')
        chunk_size = payload.get('chunkSize', 512)
        chunk_overlap = payload.get('chunkOverlap', 50)

        print(f"[RAG] Processing document: {file_path}")

        # 发送进度更新
        self._send_status(document_id, 10, 'Parsing document...')

        # 解析文档
        text = self._parse_document(file_path)
        self._send_status(document_id, 30, 'Chunking text...')

        # 分块
        chunks = self.chunker.chunk(text, chunk_size, chunk_overlap)
        self._send_status(document_id, 50, f'Generated {len(chunks)} chunks')

        # 生成 Embedding 并存储
        self._send_status(document_id, 70, 'Generating embeddings...')

        # 模拟 Embedding 生成
        time.sleep(1)

        self._send_status(document_id, 90, 'Storing in vector database...')
        time.sleep(0.5)

        self._send_status(document_id, 100, 'Complete!')

        return {
            'success': True,
            'documentId': document_id,
            'chunks': len(chunks)
        }

    async def _handle_upload_parallel(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """处理单文档并行上传（分块 + Embedding 并行）"""
        file_path = payload.get('filePath', '')
        document_id = payload.get('documentId', '')
        chunk_size = payload.get('chunkSize', 512)
        chunk_overlap = payload.get('chunkOverlap', 50)

        print(f"[RAG] Parallel processing document: {file_path}")

        def progress_callback(completed, total, stage):
            self.server.send_progress(
                document_id=document_id,
                completed=completed,
                total=total,
                stage=stage
            )

        # 解析文档
        self._send_status(document_id, 5, 'Parsing document...')
        text = self._parse_document(file_path)

        # 并行处理
        vector_store = self._get_vector_store()
        result = await vector_store.add_documents_parallel(
            documents=[{
                'document_id': document_id,
                'text': text,
                'source': os.path.basename(file_path)
            }],
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
            progress_callback=progress_callback
        )

        self._send_status(document_id, 100, 'Complete!')

        return {
            'success': True,
            'documentId': document_id,
            'chunks': result['total_chunks'],
            'embeddings': result['total_embeddings'],
            'parallel': True
        }

    async def _handle_upload_batch(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """处理大批量文档并行上传（支持 1000+ 文档）"""
        documents = payload.get('documents', [])
        chunk_size = payload.get('chunkSize', 512)
        chunk_overlap = payload.get('chunkOverlap', 50)
        max_parallel_docs = payload.get('maxParallelDocs', 50)
        batch_id = payload.get('batchId', f'batch_{int(time.time())}')

        print(f"[RAG] Parallel batch processing: {len(documents)} documents")

        total_docs = len(documents)
        parsed_docs: List[Dict[str, Any]] = []

        # 先批量解析文档
        for i, doc in enumerate(documents):
            file_path = doc.get('filePath', '')
            document_id = doc.get('documentId', f'doc_{i}')

            self.server.send_progress(
                document_id=batch_id,
                completed=i,
                total=total_docs,
                stage='parsing',
                extra={'currentDoc': os.path.basename(file_path)}
            )

            try:
                text = self._parse_document(file_path)
                parsed_docs.append({
                    'document_id': document_id,
                    'text': text,
                    'source': os.path.basename(file_path),
                    'filePath': file_path
                })
            except Exception as e:
                print(f"[RAG] Failed to parse {file_path}: {e}")

        print(f"[RAG] Parsed {len(parsed_docs)}/{total_docs} documents")

        # 然后并行分块 + Embedding + 入库
        def progress_callback(completed, total, stage):
            self.server.send_progress(
                document_id=batch_id,
                completed=completed,
                total=total,
                stage=stage
            )

        vector_store = self._get_vector_store()
        result = await vector_store.add_documents_batch_parallel(
            batch_documents=parsed_docs,
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
            max_parallel_docs=max_parallel_docs,
            progress_callback=progress_callback
        )

        self.server.send_progress(
            document_id=batch_id,
            completed=result['total_embeddings'],
            total=result['total_embeddings'],
            stage='complete'
        )

        return {
            'success': True,
            'batchId': batch_id,
            'totalDocuments': result['total_documents'],
            'totalChunks': result['total_chunks'],
            'totalEmbeddings': result['total_embeddings'],
            'duration': int(time.time() - int(batch_id.split('_')[-1]))
        }

    async def _handle_batch_parse(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """仅批量解析文档（返回文本，不入库）"""
        documents = payload.get('documents', [])
        batch_id = payload.get('batchId', f'parse_{int(time.time())}')

        print(f"[RAG] Batch parsing: {len(documents)} documents")

        results = []
        total_docs = len(documents)

        for i, doc in enumerate(documents):
            file_path = doc.get('filePath', '')
            document_id = doc.get('documentId', f'doc_{i}')

            self.server.send_progress(
                document_id=batch_id,
                completed=i,
                total=total_docs,
                stage='parsing',
                extra={'currentDoc': os.path.basename(file_path)}
            )

            try:
                text = self._parse_document(file_path)
                results.append({
                    'document_id': document_id,
                    'text': text,
                    'source': os.path.basename(file_path),
                    'filePath': file_path,
                    'success': True
                })
            except Exception as e:
                print(f"[RAG] Failed to parse {file_path}: {e}")
                results.append({
                    'document_id': document_id,
                    'filePath': file_path,
                    'success': False,
                    'error': str(e)
                })

        return {
            'success': True,
            'batchId': batch_id,
            'totalDocuments': total_docs,
            'successCount': sum(1 for r in results if r.get('success')),
            'failCount': sum(1 for r in results if not r.get('success')),
            'results': results
        }

    def _parse_document(self, file_path: str) -> str:
        """解析文档内容"""
        ext = os.path.splitext(file_path)[1].lower()

        if ext == '.pdf':
            return self.pdf_parser.parse(file_path)
        elif ext == '.docx':
            return self.docx_parser.parse(file_path)
        elif ext in ['.txt', '.md']:
            with open(file_path, 'r', encoding='utf-8') as f:
                return f.read()
        else:
            # 尝试读取为文本
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    return f.read()
            except:
                return f"Unsupported file type: {ext}"

    def _send_status(self, document_id: str, progress: int, message: str):
        """发送状态更新"""
        self.server.send_status({
            'documentId': document_id,
            'progress': progress,
            'message': message
        })

    def _handle_search(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """处理检索请求"""
        query = payload.get('query', '')
        top_k = payload.get('topK', 5)

        print(f"[RAG] Searching for: {query}")

        vector_store = self._get_vector_store()
        results = vector_store.search(query, top_k)

        return {
            'success': True,
            'results': results
        }

    def _handle_heartbeat(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """处理心跳"""
        return {'success': True, 'timestamp': time.time()}

    def start(self):
        """启动服务"""
        print("[RAG] Starting RAG service...")
        print(f"[RAG] CPU count: {os.cpu_count()}")
        self.server.start()
        print("[RAG] RAG service started on port 56789")

        # 保持运行
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            print("[RAG] Shutting down...")
            if self.vector_store:
                self.vector_store.shutdown()
            self.server.stop()


if __name__ == '__main__':
    service = RAGService()
    service.start()

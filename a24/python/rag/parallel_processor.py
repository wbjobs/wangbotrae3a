"""
并行 Embedding 处理器
使用 asyncio + 多进程池实现并行文本向量化和入库
"""
from typing import List, Dict, Any, Optional, Callable
from dataclasses import dataclass
import asyncio
from concurrent.futures import ProcessPoolExecutor, as_completed
import multiprocessing
import numpy as np
from functools import partial

from .chunker import TextChunker


@dataclass
class DocumentChunk:
    """文档块"""
    document_id: str
    chunk_index: int
    text: str
    source: str
    metadata: Dict[str, Any]


@dataclass
class EmbeddingResult:
    """Embedding 结果"""
    chunk: DocumentChunk
    embedding: List[float]


def _init_embedding_worker(model_name: str):
    """初始化 Embedding 工作进程"""
    global _embedding_model
    try:
        from sentence_transformers import SentenceTransformer
        _embedding_model = SentenceTransformer(model_name)
        print(f"[Parallel] Worker initialized with model: {model_name}")
    except ImportError:
        _embedding_model = None
        print("[Parallel] Worker: sentence-transformers not available, using mock")


def _embedding_worker(chunks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """工作进程：批量生成 Embedding"""
    global _embedding_model
    
    results = []
    texts = [c['text'] for c in chunks]
    
    if _embedding_model is not None:
        try:
            embeddings = _embedding_model.encode(texts, show_progress_bar=False).tolist()
        except Exception as e:
            print(f"[Parallel] Embedding error: {e}")
            embeddings = [np.random.randn(384).tolist() for _ in texts]
    else:
        embeddings = [np.random.randn(384).tolist() for _ in texts]
    
    for i, chunk in enumerate(chunks):
        results.append({
            'chunk': chunk,
            'embedding': embeddings[i]
        })
    
    return results


def _chunker_worker(args: Dict[str, Any]) -> List[Dict[str, Any]]:
    """工作进程：文本分块"""
    document_id = args['document_id']
    text = args['text']
    source = args['source']
    chunk_size = args.get('chunk_size', 512)
    chunk_overlap = args.get('chunk_overlap', 50)
    
    chunker = TextChunker(chunk_size=chunk_size, chunk_overlap=chunk_overlap)
    chunks = chunker.chunk(text)
    
    results = []
    for i, chunk_text in enumerate(chunks):
        results.append({
            'document_id': document_id,
            'chunk_index': i,
            'text': chunk_text,
            'source': source,
            'metadata': {
                'source': source,
                'document_id': document_id,
                'chunk_index': i
            }
        })
    
    return results


class ParallelProcessor:
    """并行处理器"""
    
    def __init__(
        self,
        model_name: str = 'paraphrase-multilingual-MiniLM-L12-v2',
        max_workers: Optional[int] = None,
        batch_size: int = 32
    ):
        self.model_name = model_name
        self.max_workers = max_workers or max(1, multiprocessing.cpu_count() - 1)
        self.batch_size = batch_size
        self._chunker_executor: Optional[ProcessPoolExecutor] = None
        self._embedding_executor: Optional[ProcessPoolExecutor] = None
        print(f"[Parallel] Processor initialized with {self.max_workers} workers")
    
    def _get_chunker_executor(self) -> ProcessPoolExecutor:
        if self._chunker_executor is None:
            self._chunker_executor = ProcessPoolExecutor(
                max_workers=min(4, self.max_workers)
            )
        return self._chunker_executor
    
    def _get_embedding_executor(self) -> ProcessPoolExecutor:
        if self._embedding_executor is None:
            self._embedding_executor = ProcessPoolExecutor(
                max_workers=self.max_workers,
                initializer=_init_embedding_worker,
                initargs=(self.model_name,)
            )
        return self._embedding_executor
    
    async def process_documents(
        self,
        documents: List[Dict[str, Any]],
        chunk_size: int = 512,
        chunk_overlap: int = 50,
        progress_callback: Optional[Callable[[int, int, str], None]] = None
    ) -> List[Dict[str, Any]]:
        """
        并行处理文档：分块 -> Embedding
        
        Args:
            documents: 文档列表，每项包含 document_id, text, source
            chunk_size: 分块大小
            chunk_overlap: 分块重叠
            progress_callback: 进度回调 (completed, total, stage)
        
        Returns:
            Embedding 结果列表
        """
        total_docs = len(documents)
        print(f"[Parallel] Processing {total_docs} documents...")
        
        # 阶段1: 并行分块
        if progress_callback:
            progress_callback(0, total_docs, 'chunking')
        
        chunk_tasks = []
        for doc in documents:
            chunk_tasks.append({
                'document_id': doc['document_id'],
                'text': doc['text'],
                'source': doc['source'],
                'chunk_size': chunk_size,
                'chunk_overlap': chunk_overlap
            })
        
        loop = asyncio.get_event_loop()
        chunker_executor = self._get_chunker_executor()
        
        all_chunks: List[Dict[str, Any]] = []
        completed_docs = 0
        
        for result in await loop.run_in_executor(
            chunker_executor,
            lambda: list(chunker_executor.map(_chunker_worker, chunk_tasks))
        ):
            all_chunks.extend(result)
            completed_docs += 1
            if progress_callback:
                progress_callback(completed_docs, total_docs, 'chunking')
        
        total_chunks = len(all_chunks)
        print(f"[Parallel] Generated {total_chunks} chunks from {total_docs} documents")
        
        # 阶段2: 批量并行 Embedding
        if progress_callback:
            progress_callback(0, total_chunks, 'embedding')
        
        # 分批处理
        batches = []
        for i in range(0, total_chunks, self.batch_size):
            batches.append(all_chunks[i:i + self.batch_size])
        
        embedding_executor = self._get_embedding_executor()
        all_results: List[Dict[str, Any]] = []
        completed_chunks = 0
        
        futures = []
        for batch in batches:
            futures.append(
                loop.run_in_executor(
                    embedding_executor,
                    lambda b=batch: _embedding_worker(b)
                )
            )
        
        for future in asyncio.as_completed(futures):
            batch_results = await future
            all_results.extend(batch_results)
            completed_chunks += len(batch_results)
            if progress_callback:
                progress_callback(completed_chunks, total_chunks, 'embedding')
        
        print(f"[Parallel] Completed {len(all_results)} embeddings")
        return all_results
    
    def shutdown(self):
        """关闭进程池"""
        if self._chunker_executor:
            self._chunker_executor.shutdown(wait=True)
            self._chunker_executor = None
        if self._embedding_executor:
            self._embedding_executor.shutdown(wait=True)
            self._embedding_executor = None
        print("[Parallel] Processor shutdown complete")
    
    def __del__(self):
        self.shutdown()

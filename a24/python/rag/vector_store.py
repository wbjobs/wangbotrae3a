"""
向量存储（ChromaDB 封装）
"""
from typing import List, Dict, Any, Optional
import os
import asyncio

from .parallel_processor import ParallelProcessor


class VectorStore:
    """向量存储"""

    def __init__(self, persist_directory: str = './data/chroma', collection_name: str = 'knowledge'):
        self.persist_directory = persist_directory
        self.collection_name = collection_name
        self._initialized = False
        self._collection = None
        self._parallel_processor: Optional[ParallelProcessor] = None

        # 确保目录存在
        os.makedirs(persist_directory, exist_ok=True)

    def _initialize(self):
        """初始化 ChromaDB（延迟加载）"""
        if self._initialized:
            return

        try:
            import chromadb
            from chromadb.config import Settings

            self._client = chromadb.PersistentClient(
                path=self.persist_directory,
                settings=Settings(anonymized_telemetry=False)
            )
            self._collection = self._client.get_or_create_collection(
                name=self.collection_name
            )
            self._initialized = True
            print(f"[VectorStore] ChromaDB initialized: {self.persist_directory}")
        except ImportError:
            print("[VectorStore] chromadb not available, using in-memory storage")
            self._docs = []
            self._initialized = False

    def _get_parallel_processor(self) -> ParallelProcessor:
        """获取并行处理器"""
        if self._parallel_processor is None:
            self._parallel_processor = ParallelProcessor()
        return self._parallel_processor

    def add_documents(self, documents: List[str], metadatas: Optional[List[Dict[str, Any]]] = None,
                      ids: Optional[List[str]] = None) -> None:
        """添加文档到向量存储"""
        if not self._initialized:
            self._initialize()

        if self._collection:
            self._collection.add(
                documents=documents,
                metadatas=metadatas,
                ids=ids or [f'doc_{i}_{hash(documents[i])}' for i in range(len(documents))]
            )
        else:
            # Fallback: in-memory storage
            for i, doc in enumerate(documents):
                self._docs.append({
                    'document': doc,
                    'metadata': metadatas[i] if metadatas else None,
                    'id': ids[i] if ids else f'doc_{len(self._docs)}'
                })

    async def add_documents_parallel(
        self,
        documents: List[Dict[str, Any]],
        chunk_size: int = 512,
        chunk_overlap: int = 50,
        progress_callback: Optional[callable] = None
    ) -> Dict[str, Any]:
        """
        并行添加文档：分块 -> Embedding -> 入库
        
        Args:
            documents: 文档列表，每项包含 document_id, text, source
            chunk_size: 分块大小
            chunk_overlap: 分块重叠
            progress_callback: 进度回调 (completed, total, stage, document_id)
        
        Returns:
            处理结果统计
        """
        if not self._initialized:
            self._initialize()
        
        processor = self._get_parallel_processor()
        
        total_docs = len(documents)
        total_chunks = 0
        total_embeddings = 0
        
        def wrapped_progress(completed, total, stage):
            if progress_callback:
                progress_callback(completed, total, stage)
        
        # 1. 并行分块和 Embedding
        results = await processor.process_documents(
            documents=documents,
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
            progress_callback=wrapped_progress
        )
        
        total_chunks = len(results)
        
        # 2. 批量入库到 ChromaDB
        if results:
            chunks_text = []
            chunks_metadata = []
            chunks_ids = []
            
            for result in results:
                chunk = result['chunk']
                embedding = result['embedding']
                
                chunk_id = f"{chunk['document_id']}_chunk_{chunk['chunk_index']}"
                
                chunks_text.append(chunk['text'])
                chunks_metadata.append(chunk['metadata'])
                chunks_ids.append(chunk_id)
            
            # 分批入库（每批 1000 条）
            batch_size = 1000
            for i in range(0, len(chunks_text), batch_size):
                batch_text = chunks_text[i:i + batch_size]
                batch_metadata = chunks_metadata[i:i + batch_size]
                batch_ids = chunks_ids[i:i + batch_size]
                
                if progress_callback:
                    progress_callback(
                        i + len(batch_text),
                        len(chunks_text),
                        'storing'
                    )
                
                if self._collection:
                    # 使用预计算的 embeddings
                    batch_embeddings = [results[j]['embedding'] for j in range(i, min(i + batch_size, len(results)))]
                    self._collection.add(
                        documents=batch_text,
                        embeddings=batch_embeddings,
                        metadatas=batch_metadata,
                        ids=batch_ids
                    )
                else:
                    # Fallback in-memory
                    for j, text in enumerate(batch_text):
                        self._docs.append({
                            'document': text,
                            'metadata': batch_metadata[j],
                            'id': batch_ids[j]
                        })
                
                total_embeddings += len(batch_text)
        
        return {
            'total_documents': total_docs,
            'total_chunks': total_chunks,
            'total_embeddings': total_embeddings,
            'chunks': total_chunks
        }

    async def add_documents_batch_parallel(
        self,
        batch_documents: List[Dict[str, Any]],
        chunk_size: int = 512,
        chunk_overlap: int = 50,
        max_parallel_docs: int = 50,
        progress_callback: Optional[callable] = None
    ) -> Dict[str, Any]:
        """
        大批量并行处理（如 1000 篇 PDF），自动分批
        
        Args:
            batch_documents: 大批量文档
            chunk_size: 分块大小
            chunk_overlap: 分块重叠
            max_parallel_docs: 每批最大并行文档数
            progress_callback: 进度回调
        
        Returns:
            处理结果统计
        """
        total_docs = len(batch_documents)
        total_chunks = 0
        total_embeddings = 0
        
        # 分批处理
        for start in range(0, total_docs, max_parallel_docs):
            end = min(start + max_parallel_docs, total_docs)
            batch = batch_documents[start:end]
            
            if progress_callback:
                progress_callback(start, total_docs, 'batch_processing')
            
            result = await self.add_documents_parallel(
                documents=batch,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
                progress_callback=progress_callback
            )
            
            total_chunks += result['total_chunks']
            total_embeddings += result['total_embeddings']
        
        return {
            'total_documents': total_docs,
            'total_chunks': total_chunks,
            'total_embeddings': total_embeddings
        }

    def search(self, query: str, n_results: int = 5) -> List[Dict[str, Any]]:
        """搜索相似文档"""
        if not self._initialized:
            self._initialize()

        if self._collection:
            results = self._collection.query(
                query_texts=[query],
                n_results=n_results
            )

            formatted_results = []
            for i in range(len(results['documents'][0])):
                formatted_results.append({
                    'content': results['documents'][0][i],
                    'source': results['metadatas'][0][i].get('source', 'unknown') if results['metadatas'] else 'unknown',
                    'score': results['distances'][0][i] if 'distances' in results else 0.0
                })
            return formatted_results
        else:
            # Fallback: simple keyword search
            results = []
            for doc in self._docs:
                if query.lower() in doc['document'].lower():
                    results.append({
                        'content': doc['document'],
                        'source': doc['metadata'].get('source', 'unknown') if doc['metadata'] else 'unknown',
                        'score': 0.8
                    })
            return results[:n_results]

    def delete(self, ids: List[str]) -> None:
        """删除文档"""
        if not self._initialized:
            self._initialize()

        if self._collection:
            self._collection.delete(ids=ids)
        else:
            self._docs = [d for d in self._docs if d['id'] not in ids]

    def count(self) -> int:
        """获取文档数量"""
        if not self._initialized:
            self._initialize()

        if self._collection:
            return self._collection.count()
        else:
            return len(self._docs)
    
    def shutdown(self):
        """关闭资源"""
        if self._parallel_processor:
            self._parallel_processor.shutdown()
            self._parallel_processor = None

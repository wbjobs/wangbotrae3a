import json
import numpy as np
import faiss
from typing import List, Dict, Tuple
from openai import OpenAI
from config import Config
from hybrid_search import HybridSearcher


class VectorStore:
    def __init__(self):
        Config.ensure_dirs()
        self.client = OpenAI(
            api_key=Config.OPENAI_API_KEY,
            base_url=Config.OPENAI_API_BASE
        )
        self.embedding_model = Config.OPENAI_EMBEDDING_MODEL
        self.index = None
        self.chunks = []
        self.dimension = None
        self.hybrid_searcher = HybridSearcher()

    def get_embedding(self, text: str) -> List[float]:
        text = text.replace("\n", " ")
        response = self.client.embeddings.create(
            input=[text],
            model=self.embedding_model
        )
        return response.data[0].embedding

    def get_embeddings_batch(self, texts: List[str]) -> List[List[float]]:
        cleaned_texts = [t.replace("\n", " ") for t in texts]
        response = self.client.embeddings.create(
            input=cleaned_texts,
            model=self.embedding_model
        )
        return [item.embedding for item in response.data]

    def build_index(self, chunks: List[Dict], show_progress: bool = True):
        print(f"\n[2/4] 正在生成文本向量 (模型: {self.embedding_model})")
        self.chunks = chunks

        texts = [chunk["content"] for chunk in chunks]
        batch_size = 10
        all_embeddings = []

        for i in range(0, len(texts), batch_size):
            batch = texts[i:i + batch_size]
            if show_progress:
                print(f"    正在处理第 {i // batch_size + 1} 批 (共 {(len(texts) - 1) // batch_size + 1} 批)")
            batch_embeddings = self.get_embeddings_batch(batch)
            all_embeddings.extend(batch_embeddings)

        embeddings_array = np.array(all_embeddings).astype('float32')
        self.dimension = embeddings_array.shape[1]
        print(f"    向量维度: {self.dimension}")

        self.index = faiss.IndexFlatL2(self.dimension)
        self.index.add(embeddings_array)
        print(f"[3/4] FAISS 索引已构建，包含 {self.index.ntotal} 个向量")

        self.hybrid_searcher.initialize(self.chunks, self)

    def search(self, query: str, top_k: int = None) -> List[Tuple[Dict, float]]:
        top_k = top_k or Config.TOP_K

        if self.index is None:
            raise ValueError("索引尚未构建，请先调用 build_index 或 load_index")

        query_embedding = self.get_embedding(query)
        query_array = np.array([query_embedding]).astype('float32')

        distances, indices = self.index.search(query_array, top_k)

        results = []
        for i in range(top_k):
            chunk_idx = indices[0][i]
            distance = float(distances[0][i])
            chunk = self.chunks[chunk_idx].copy()
            chunk["index"] = chunk_idx
            results.append((chunk, distance))

        return results

    def hybrid_search(self, query: str, top_k: int = None, bm25_top_k: int = 20,
                      vector_weight: float = 0.6, bm25_weight: float = 0.4,
                      show_details: bool = False) -> List[Tuple[Dict, float]]:
        top_k = top_k or Config.TOP_K

        if self.index is None:
            raise ValueError("索引尚未构建，请先调用 build_index 或 load_index")

        self.hybrid_searcher.set_weights(vector_weight, bm25_weight)
        return self.hybrid_searcher.search(
            query,
            top_k=top_k,
            bm25_top_k=bm25_top_k,
            show_details=show_details
        )

    def save(self):
        if self.index is None:
            raise ValueError("索引尚未构建")

        print(f"\n[4/4] 正在保存索引到本地...")
        faiss.write_index(self.index, Config.FAISS_INDEX_FILE)

        with open(Config.CHUNKS_FILE, 'w', encoding='utf-8') as f:
            json.dump(self.chunks, f, ensure_ascii=False, indent=2)

        print(f"    FAISS 索引已保存到: {Config.FAISS_INDEX_FILE}")
        print(f"    文本块信息已保存到: {Config.CHUNKS_FILE}")

    def load(self) -> bool:
        try:
            self.index = faiss.read_index(Config.FAISS_INDEX_FILE)
            self.dimension = self.index.d

            with open(Config.CHUNKS_FILE, 'r', encoding='utf-8') as f:
                self.chunks = json.load(f)

            self.hybrid_searcher.initialize(self.chunks, self)

            print(f"已加载本地索引，包含 {self.index.ntotal} 个向量")
            return True
        except Exception as e:
            print(f"加载本地索引失败: {e}")
            return False

    def exists(self) -> bool:
        import os
        return os.path.exists(Config.FAISS_INDEX_FILE) and os.path.exists(Config.CHUNKS_FILE)


if __name__ == "__main__":
    vs = VectorStore()

    if vs.exists():
        print("找到已存在的索引，正在加载...")
        vs.load()

        query = input("\n请输入测试查询: ")
        results = vs.search(query, top_k=3)

        print(f"\n检索到 Top 3 相关片段:\n")
        for i, (chunk, distance) in enumerate(results, 1):
            print(f"--- 排名 {i} (距离: {distance:.4f}) ---")
            print(f"块 ID: {chunk['id']}, 字符数: {chunk['char_count']}")
            print(f"内容: {chunk['content'][:300]}...\n")
    else:
        print("未找到索引，请先运行 main.py 构建索引")

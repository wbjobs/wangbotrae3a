import re
import math
from typing import List, Dict, Tuple
from collections import Counter
import jieba


class BM25Okapi:
    def __init__(self, k1: float = 1.5, b: float = 0.75):
        self.k1 = k1
        self.b = b
        self.corpus = []
        self.corpus_tokens = []
        self.doc_lengths = []
        self.avg_doc_length = 0
        self.df = Counter()
        self.idf = {}
        self.n_docs = 0

    @staticmethod
    def tokenize(text: str) -> List[str]:
        text = text.lower()
        text = re.sub(r'[^\w\u4e00-\u9fff]', ' ', text)
        words = jieba.lcut(text)
        words = [w.strip() for w in words if w.strip()]
        return words

    def fit(self, corpus: List[str]):
        self.corpus = corpus
        self.n_docs = len(corpus)

        self.corpus_tokens = []
        for doc in corpus:
            tokens = self.tokenize(doc)
            self.corpus_tokens.append(tokens)
            self.doc_lengths.append(len(tokens))

        self.avg_doc_length = sum(self.doc_lengths) / self.n_docs if self.n_docs > 0 else 0

        self.df = Counter()
        for tokens in self.corpus_tokens:
            unique_tokens = set(tokens)
            self.df.update(unique_tokens)

        self.idf = {}
        for token, freq in self.df.items():
            self.idf[token] = math.log((self.n_docs - freq + 0.5) / (freq + 0.5) + 1)

    def get_score(self, query_tokens: List[str], doc_idx: int) -> float:
        score = 0.0
        doc_tokens = self.corpus_tokens[doc_idx]
        doc_len = self.doc_lengths[doc_idx]
        tf = Counter(doc_tokens)

        for q_token in query_tokens:
            if q_token not in self.idf:
                continue

            idf = self.idf[q_token]
            term_freq = tf.get(q_token, 0)
            if term_freq == 0:
                continue

            numerator = term_freq * (self.k1 + 1)
            denominator = term_freq + self.k1 * (1 - self.b + self.b * (doc_len / self.avg_doc_length))
            score += idf * (numerator / denominator)

        return score

    def search(self, query: str, top_k: int = None) -> List[Tuple[int, float]]:
        query_tokens = self.tokenize(query)
        if not query_tokens:
            return []

        scores = []
        for doc_idx in range(self.n_docs):
            score = self.get_score(query_tokens, doc_idx)
            if score > 0:
                scores.append((doc_idx, score))

        scores.sort(key=lambda x: x[1], reverse=True)

        if top_k is not None:
            scores = scores[:top_k]

        return scores


class KeywordFilter:
    def __init__(self):
        self.bm25 = BM25Okapi()
        self.chunks = []

    def fit(self, chunks: List[Dict]):
        self.chunks = chunks
        corpus = [chunk["content"] for chunk in chunks]
        self.bm25.fit(corpus)

    def filter(self, query: str, top_k: int = 20) -> List[Tuple[Dict, float]]:
        if not self.chunks:
            return []

        results = self.bm25.search(query, top_k=top_k)

        filtered = []
        for doc_idx, score in results:
            chunk = self.chunks[doc_idx].copy()
            chunk["bm25_score"] = score
            chunk["index"] = doc_idx
            filtered.append((chunk, score))

        return filtered

    def get_keyword_match_score(self, query: str, text: str) -> float:
        query_tokens = set(self.bm25.tokenize(query))
        text_tokens = set(self.bm25.tokenize(text))

        if not query_tokens:
            return 0.0

        matched = query_tokens & text_tokens
        return len(matched) / len(query_tokens)


class HybridSearcher:
    def __init__(self):
        self.bm25 = KeywordFilter()
        self.vector_store = None
        self.bm25_top_k = 20
        self.vector_weight = 0.6
        self.bm25_weight = 0.4

    def initialize(self, chunks: List[Dict], vector_store):
        self.bm25.fit(chunks)
        self.vector_store = vector_store

    def set_weights(self, vector_weight: float, bm25_weight: float):
        self.vector_weight = vector_weight
        self.bm25_weight = bm25_weight

    def _normalize_scores(self, results: List[Tuple[Dict, float]]) -> List[Tuple[Dict, float, float]]:
        if not results:
            return []

        scores = [score for _, score in results]
        min_score = min(scores)
        max_score = max(scores)

        if max_score == min_score:
            return [(chunk, 1.0, score) for chunk, score in results]

        normalized = []
        for chunk, score in results:
            norm_score = (score - min_score) / (max_score - min_score)
            normalized.append((chunk, norm_score, score))

        return normalized

    def search(self, query: str, top_k: int = None, bm25_top_k: int = None, show_details: bool = False) -> List[Tuple[Dict, float]]:
        top_k = top_k or 3
        bm25_top_k = bm25_top_k or self.bm25_top_k

        if show_details:
            print(f"    [阶段1] BM25 关键词检索，候选池大小: {bm25_top_k}")

        bm25_results = self.bm25.filter(query, top_k=bm25_top_k)

        if not bm25_results:
            if show_details:
                print(f"    [阶段1] BM25 未找到匹配，回退到纯向量检索")
            return self.vector_store.search(query, top_k)

        if show_details:
            print(f"    [阶段1] BM25 检索到 {len(bm25_results)} 个候选")
            for i, (chunk, score) in enumerate(bm25_results[:5], 1):
                print(f"        {i}. 块{chunk['index']}: BM25分数={score:.4f}, 预览={chunk['content'][:40]}...")

        candidate_indices = [chunk["index"] for chunk, _ in bm25_results]

        if show_details:
            print(f"\n    [阶段2] 在候选池中进行向量相似度重排序")

        query_embedding = self.vector_store.get_embedding(query)
        query_array = __import__('numpy').array([query_embedding]).astype('float32')

        all_embeddings = self.vector_store.index.reconstruct_n(0, self.vector_store.index.ntotal)
        candidate_embeddings = all_embeddings[candidate_indices]

        import faiss
        temp_index = faiss.IndexFlatL2(self.vector_store.dimension)
        temp_index.add(candidate_embeddings)

        distances, local_indices = temp_index.search(query_array, min(top_k, len(candidate_indices)))

        vector_results = []
        for i in range(min(top_k, len(candidate_indices[0]))):
            local_idx = local_indices[0][i]
            original_idx = candidate_indices[local_idx]
            distance = float(distances[0][i])
            chunk = self.vector_store.chunks[original_idx].copy()
            chunk["index"] = original_idx
            vector_results.append((chunk, distance))

        bm25_normalized = self._normalize_scores(bm25_results)
        vector_normalized = self._normalize_scores(vector_results)

        bm25_dict = {chunk["index"]: norm_score for chunk, norm_score, _ in bm25_normalized}
        vector_dict = {chunk["index"]: (1.0 - norm_score) for chunk, norm_score, _ in vector_normalized}

        final_scores = []
        for chunk, vec_score, _ in vector_normalized:
            idx = chunk["index"]
            bm25_norm = bm25_dict.get(idx, 0.0)
            vec_norm = vector_dict.get(idx, 0.0)

            hybrid_score = self.vector_weight * vec_norm + self.bm25_weight * bm25_norm
            final_scores.append((chunk, hybrid_score, bm25_norm, vec_norm))

        final_scores.sort(key=lambda x: x[1], reverse=True)

        if show_details:
            print(f"    [阶段2] 混合排序完成 (向量权重={self.vector_weight}, BM25权重={self.bm25_weight})")
            for i, (chunk, hybrid, bm25_norm, vec_norm) in enumerate(final_scores, 1):
                print(f"        排名{i}: 块{chunk['index']}, 混合分={hybrid:.4f} "
                      f"(BM25={bm25_norm:.4f}, 向量={vec_norm:.4f})")

        return [(chunk, hybrid_score) for chunk, hybrid_score, _, _ in final_scores]

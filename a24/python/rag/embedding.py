"""
Embedding 模型
"""
from typing import List
import numpy as np


class EmbeddingModel:
    """文本向量化模型"""

    def __init__(self, model_name: str = 'paraphrase-multilingual-MiniLM-L12-v2'):
        self.model_name = model_name
        self.dimension = 384
        self._initialized = False

    def _initialize(self):
        """初始化模型（延迟加载）"""
        if self._initialized:
            return

        try:
            from sentence_transformers import SentenceTransformer
            self._model = SentenceTransformer(self.model_name)
            self._initialized = True
        except ImportError:
            print("[Embedding] sentence-transformers not available, using mock embeddings")
            self._initialized = False

    def encode(self, text: str) -> List[float]:
        """将文本编码为向量"""
        if not self._initialized:
            self._initialize()

        if hasattr(self, '_model'):
            return self._model.encode(text).tolist()
        else:
            # Mock embedding for development
            return np.random.randn(self.dimension).tolist()

    def encode_batch(self, texts: List[str]) -> List[List[float]]:
        """批量编码文本"""
        if not self._initialized:
            self._initialize()

        if hasattr(self, '_model'):
            return self._model.encode(texts).tolist()
        else:
            # Mock embeddings for development
            return [np.random.randn(self.dimension).tolist() for _ in texts]

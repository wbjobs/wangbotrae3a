"""
文本分块器
"""
import re
from typing import List


class TextChunker:
    """文本分块器"""

    def __init__(self, chunk_size: int = 512, chunk_overlap: int = 50):
        self.chunk_size = chunk_size
        self.chunk_overlap = chunk_overlap

    def chunk(self, text: str, chunk_size: int = None, chunk_overlap: int = None) -> List[str]:
        """将文本分块"""
        chunk_size = chunk_size or self.chunk_size
        chunk_overlap = chunk_overlap or self.chunk_overlap

        if not text:
            return []

        # 按句子分割
        sentences = self._split_sentences(text)

        chunks = []
        current_chunk = []
        current_length = 0

        for sentence in sentences:
            sentence_length = len(sentence)

            if current_length + sentence_length > chunk_size and current_chunk:
                # 保存当前块
                chunk = ''.join(current_chunk)
                chunks.append(chunk)

                # 保留重叠部分
                overlap_length = 0
                overlap_sentences = []
                for s in reversed(current_chunk):
                    if overlap_length + len(s) <= chunk_overlap:
                        overlap_sentences.insert(0, s)
                        overlap_length += len(s)
                    else:
                        break

                current_chunk = overlap_sentences
                current_length = overlap_length

            current_chunk.append(sentence)
            current_length += sentence_length

        if current_chunk:
            chunks.append(''.join(current_chunk))

        return chunks

    def _split_sentences(self, text: str) -> List[str]:
        """按句子分割文本"""
        # 简单的句子分割正则
        sentence_endings = r'([。！？.!?])'
        parts = re.split(sentence_endings, text)

        sentences = []
        for i in range(0, len(parts) - 1, 2):
            if i + 1 < len(parts):
                sentence = parts[i] + parts[i + 1]
                if sentence.strip():
                    sentences.append(sentence)

        # 处理最后一部分
        if len(parts) % 2 == 1 and parts[-1].strip():
            sentences.append(parts[-1])

        return sentences if sentences else [text]

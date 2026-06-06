import time
from typing import List, Dict, Tuple
from openai import OpenAI
from config import Config
from vector_store import VectorStore


class RAGEngine:
    def __init__(self, vector_store: VectorStore, use_hybrid: bool = True):
        self.vector_store = vector_store
        self.client = OpenAI(
            api_key=Config.OPENAI_API_KEY,
            base_url=Config.OPENAI_API_BASE
        )
        self.chat_model = Config.OPENAI_CHAT_MODEL
        self.top_k = Config.TOP_K
        self.use_hybrid = use_hybrid
        self.vector_weight = 0.6
        self.bm25_weight = 0.4
        self.bm25_top_k = 20

    def _build_prompt(self, query: str, retrieved_chunks: List[Tuple[Dict, float]]) -> str:
        context_parts = []
        for i, (chunk, distance) in enumerate(retrieved_chunks, 1):
            context_parts.append(
                f"[参考片段 {i}]\n"
                f"相似度距离: {distance:.4f}\n"
                f"内容: {chunk['content']}\n"
            )

        context = "\n".join(context_parts)

        prompt = f"""你是一个专业的知识问答助手，请根据以下提供的参考片段来回答用户的问题。

【重要规则】
1. 只使用参考片段中包含的信息来回答问题
2. 如果参考片段中没有相关信息，请明确说明"根据提供的文档，无法回答该问题"
3. 回答要准确、简洁，避免编造信息
4. 如果参考片段中有多个相关信息，请综合整理后回答

=================== 参考片段 ===================

{context}

=================== 用户问题 ===================

用户问题: {query}

请给出你的回答:"""

        return prompt

    def _retrieve(self, query: str, top_k: int = None) -> List[Tuple[Dict, float]]:
        print("\n" + "=" * 60)
        print("🔍 【检索阶段】")
        print("=" * 60)
        print(f"查询问题: {query}")
        print(f"检索数量: Top {top_k or self.top_k}")
        print(f"检索模式: {'混合检索 (BM25+向量)' if self.use_hybrid else '纯向量检索'}")
        print(f"开始检索...")

        start_time = time.time()

        if self.use_hybrid:
            results = self.vector_store.hybrid_search(
                query,
                top_k=top_k or self.top_k,
                bm25_top_k=self.bm25_top_k,
                vector_weight=self.vector_weight,
                bm25_weight=self.bm25_weight,
                show_details=True
            )
        else:
            results = self.vector_store.search(query, top_k or self.top_k)

        retrieve_time = time.time() - start_time

        print(f"\n检索完成，耗时: {retrieve_time:.3f} 秒")
        print(f"\n最终检索到的相关片段:\n")

        for i, (chunk, score) in enumerate(results, 1):
            if self.use_hybrid:
                print(f"--- 片段 {i} (混合分数: {score:.4f}) ---")
            else:
                print(f"--- 片段 {i} (向量距离: {score:.4f}) ---")
            print(f"块索引: {chunk.get('index', 'N/A')}, 字符数: {chunk['char_count']}")
            print(f"内容预览: {chunk['content'][:150]}...\n")

        return results

    def _generate(self, query: str, retrieved_chunks: List[Tuple[Dict, float]]) -> str:
        print("=" * 60)
        print("🤖 【生成阶段】")
        print("=" * 60)
        print(f"使用模型: {self.chat_model}")
        print(f"已拼接 {len(retrieved_chunks)} 个参考片段到 Prompt")

        prompt = self._build_prompt(query, retrieved_chunks)
        print(f"Prompt 总长度: {len(prompt)} 字符")
        print("正在调用 LLM 生成答案...\n")

        start_time = time.time()
        response = self.client.chat.completions.create(
            model=self.chat_model,
            messages=[
                {"role": "system", "content": "你是一个专业的知识问答助手，严格根据提供的参考信息回答问题。"},
                {"role": "user", "content": prompt}
            ],
            temperature=0.1,
            max_tokens=1000
        )
        generate_time = time.time() - start_time

        answer = response.choices[0].message.content
        print(f"生成完成，耗时: {generate_time:.3f} 秒")
        print(f"Token 使用量: 提示词 {response.usage.prompt_tokens} + "
              f"生成 {response.usage.completion_tokens} = "
              f"总计 {response.usage.total_tokens}\n")

        return answer

    def query(self, question: str, top_k: int = None) -> Dict:
        retrieved_chunks = self._retrieve(question, top_k)
        answer = self._generate(question, retrieved_chunks)

        print("=" * 60)
        print("📝 【最终答案】")
        print("=" * 60)
        print(answer)
        print("=" * 60 + "\n")

        return {
            "question": question,
            "retrieved_chunks": [
                {
                    "chunk": chunk,
                    "distance": distance
                }
                for chunk, distance in retrieved_chunks
            ],
            "answer": answer
        }

    def stream_query(self, question: str, top_k: int = None):
        retrieved_chunks = self._retrieve(question, top_k)

        print("=" * 60)
        print("🤖 【生成阶段】(流式输出)")
        print("=" * 60)
        print(f"使用模型: {self.chat_model}")
        print(f"已拼接 {len(retrieved_chunks)} 个参考片段到 Prompt")

        prompt = self._build_prompt(question, retrieved_chunks)
        print(f"Prompt 总长度: {len(prompt)} 字符")
        print("正在调用 LLM 生成答案...\n")
        print("=" * 60)
        print("📝 【最终答案】")
        print("=" * 60)

        start_time = time.time()
        stream = self.client.chat.completions.create(
            model=self.chat_model,
            messages=[
                {"role": "system", "content": "你是一个专业的知识问答助手，严格根据提供的参考信息回答问题。"},
                {"role": "user", "content": prompt}
            ],
            temperature=0.1,
            max_tokens=1000,
            stream=True
        )

        full_answer = ""
        for chunk in stream:
            if chunk.choices[0].delta.content is not None:
                content = chunk.choices[0].delta.content
                full_answer += content
                print(content, end='', flush=True)

        generate_time = time.time() - start_time
        print("\n" + "=" * 60)
        print(f"\n生成完成，耗时: {generate_time:.3f} 秒")
        print("=" * 60 + "\n")

        return {
            "question": question,
            "retrieved_chunks": [
                {
                    "chunk": chunk,
                    "distance": distance
                }
                for chunk, distance in retrieved_chunks
            ],
            "answer": full_answer
        }

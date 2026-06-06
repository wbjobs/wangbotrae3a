import os
import sys
import argparse
from config import Config
from pdf_parser import PDFParser
from vector_store import VectorStore
from rag_engine import RAGEngine


def print_header():
    print("\n" + "=" * 60)
    print("📚 手写 RAG 系统 - 检索增强生成问答")
    print("=" * 60)
    print("流程: PDF解析 → 文本分块 → 向量化 → 相似度检索 → LLM生成")
    print("=" * 60 + "\n")


def build_knowledge_base(pdf_path: str = None, rebuild: bool = False):
    Config.ensure_dirs()

    vector_store = VectorStore()

    if not rebuild and vector_store.exists():
        print("📂 检测到已存在的向量索引，正在加载...")
        if vector_store.load():
            print("✅ 索引加载成功！\n")
            return vector_store
        else:
            print("⚠️  索引加载失败，将重新构建...\n")

    if pdf_path is None:
        pdf_files = [f for f in os.listdir(Config.DATA_DIR) if f.lower().endswith('.pdf')]
        if not pdf_files:
            print(f"❌ 错误: 在 {Config.DATA_DIR} 目录中未找到 PDF 文件")
            print(f"请将 PDF 文件放入该目录，或使用 --pdf 参数指定文件路径")
            sys.exit(1)
        pdf_path = os.path.join(Config.DATA_DIR, pdf_files[0])
    else:
        if not os.path.exists(pdf_path):
            print(f"❌ 错误: 找不到 PDF 文件 {pdf_path}")
            sys.exit(1)

    parser = PDFParser()
    chunks = parser.parse_pdf(pdf_path)

    vector_store.build_index(chunks)
    vector_store.save()

    print("\n✅ 知识库构建完成！\n")
    return vector_store


def interactive_mode(rag_engine: RAGEngine, stream: bool = False):
    print("\n💬 进入交互式问答模式 (输入 'exit' 或 'quit' 退出)")
    print("-" * 60)

    while True:
        try:
            question = input("\n请输入您的问题: ").strip()

            if question.lower() in ['exit', 'quit', '退出']:
                print("👋 再见！")
                break

            if not question:
                continue

            if stream:
                rag_engine.stream_query(question)
            else:
                rag_engine.query(question)

        except KeyboardInterrupt:
            print("\n\n👋 再见！")
            break
        except Exception as e:
            print(f"\n❌ 发生错误: {e}")


def single_query(rag_engine: RAGEngine, question: str, stream: bool = False):
    if stream:
        return rag_engine.stream_query(question)
    else:
        return rag_engine.query(question)


def main():
    parser = argparse.ArgumentParser(
        description="手写 RAG 系统 - 基于 PDF 的检索增强生成问答系统",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  python main.py --build                          # 构建知识库
  python main.py --build --pdf doc.pdf            # 使用指定 PDF 构建
  python main.py --rebuild                        # 强制重建知识库
  python main.py                                   # 交互式问答 (默认混合检索)
  python main.py --question "什么是RAG?"           # 单次查询
  python main.py --stream                          # 使用流式输出
  python main.py --vector-only                     # 仅用纯向量检索
  python main.py --vector-weight 0.7 --bm25-weight 0.3  # 调整权重
  python main.py --bm25-top-k 30                   # 调整 BM25 候选池大小
        """
    )

    parser.add_argument("--build", action="store_true", help="构建向量知识库")
    parser.add_argument("--rebuild", action="store_true", help="强制重建向量知识库")
    parser.add_argument("--pdf", type=str, help="指定 PDF 文件路径")
    parser.add_argument("--question", "-q", type=str, help="单次查询问题")
    parser.add_argument("--stream", action="store_true", help="使用流式输出答案")
    parser.add_argument("--top-k", type=int, help="检索的相关片段数量 (默认: 3)")
    parser.add_argument("--vector-only", action="store_true", help="仅使用纯向量检索，关闭混合检索")
    parser.add_argument("--vector-weight", type=float, default=0.6, help="混合检索中向量相似度的权重 (默认: 0.6)")
    parser.add_argument("--bm25-weight", type=float, default=0.4, help="混合检索中 BM25 关键词的权重 (默认: 0.4)")
    parser.add_argument("--bm25-top-k", type=int, default=20, help="BM25 初步筛选的候选池大小 (默认: 20)")

    args = parser.parse_args()

    print_header()

    if args.top_k:
        Config.TOP_K = args.top_k

    if not Config.OPENAI_API_KEY:
        print("❌ 错误: 未配置 OPENAI_API_KEY")
        print("请创建 .env 文件并配置 OPENAI_API_KEY，参考 .env.example")
        sys.exit(1)

    rebuild = args.rebuild
    pdf_path = args.pdf if args.pdf else None

    if args.build or args.rebuild:
        build_knowledge_base(pdf_path, rebuild)
        print("提示: 运行 'python main.py' 进入问答模式")
        return

    vector_store = build_knowledge_base(pdf_path, rebuild)
    rag_engine = RAGEngine(vector_store, use_hybrid=not args.vector_only)
    rag_engine.vector_weight = args.vector_weight
    rag_engine.bm25_weight = args.bm25_weight
    rag_engine.bm25_top_k = args.bm25_top_k

    if args.question:
        single_query(rag_engine, args.question, args.stream)
    else:
        interactive_mode(rag_engine, args.stream)


if __name__ == "__main__":
    main()

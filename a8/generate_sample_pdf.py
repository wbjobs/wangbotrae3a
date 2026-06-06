import os
from config import Config


def generate_sample_pdf():
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.units import inch
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak
        from reportlab.lib import colors
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
    except ImportError:
        print("需要安装 reportlab 库来生成示例 PDF")
        print("请运行: pip install reportlab")
        return False

    output_path = os.path.join(Config.DATA_DIR, "RAG技术详解.pdf")

    try:
        pdfmetrics.registerFont(TTFont('SimSun', 'C:/Windows/Fonts/simsun.ttc'))
        font_name = 'SimSun'
    except:
        try:
            pdfmetrics.registerFont(TTFont('MicrosoftYaHei', 'C:/Windows/Fonts/msyh.ttc'))
            font_name = 'MicrosoftYaHei'
        except:
            font_name = 'Helvetica'

    doc = SimpleDocTemplate(output_path, pagesize=A4,
                            rightMargin=72, leftMargin=72,
                            topMargin=72, bottomMargin=72)

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        'CustomTitle',
        parent=styles['Heading1'],
        fontName=font_name,
        fontSize=20,
        leading=24,
        spaceAfter=20,
        textColor=colors.HexColor('#1a365d')
    )

    heading_style = ParagraphStyle(
        'CustomHeading',
        parent=styles['Heading2'],
        fontName=font_name,
        fontSize=14,
        leading=18,
        spaceBefore=15,
        spaceAfter=10,
        textColor=colors.HexColor('#2c5282')
    )

    body_style = ParagraphStyle(
        'CustomBody',
        parent=styles['BodyText'],
        fontName=font_name,
        fontSize=11,
        leading=16,
        spaceAfter=8,
        firstLineIndent=22,
        textColor=colors.HexColor('#2d3748')
    )

    story = []

    story.append(Paragraph("RAG 技术完全指南", title_style))
    story.append(Paragraph("检索增强生成技术原理与实践", ParagraphStyle(
        'Subtitle', parent=body_style, fontSize=13, textColor=colors.HexColor('#4a5568'),
        alignment=1, spaceAfter=30)))

    story.append(Spacer(1, 0.5 * inch))

    story.append(Paragraph("第一章 什么是 RAG", heading_style))
    story.append(Paragraph(
        "RAG（Retrieval-Augmented Generation，检索增强生成）是一种结合了信息检索和文本生成的人工智能技术框架。"
        "它通过从外部知识库中检索相关信息，并将这些信息作为上下文提供给大语言模型（LLM），从而生成更准确、更可靠的回答。",
        body_style))
    story.append(Paragraph(
        "RAG 技术的核心思想是：与其让大语言模型完全依赖训练时学到的知识来生成回答，不如在生成回答之前，"
        "先从一个可更新的知识库中检索出最相关的信息片段，然后让模型基于这些检索到的信息来生成答案。"
        "这种方法不仅可以提高回答的准确性，还能让模型访问到训练数据之外的最新信息。",
        body_style))
    story.append(Paragraph(
        "RAG 最早由 Meta（原 Facebook）的研究团队在 2020 年的论文《Retrieval-Augmented Generation for "
        "Knowledge-Intensive NLP Tasks》中提出。随着大语言模型的快速发展，RAG 已经成为企业落地 LLM 应用的标准架构之一，"
        "被广泛应用于智能客服、知识问答、文档分析等场景。",
        body_style))

    story.append(Paragraph("第二章 RAG 的核心优势", heading_style))
    story.append(Paragraph(
        "相比传统的纯生成式问答系统，RAG 具有以下显著优势：",
        body_style))
    story.append(Paragraph(
        "<b>1. 时效性强</b>：大语言模型的训练数据有截止日期，无法回答训练完成后发生的事件。"
        "而 RAG 可以随时更新知识库，确保模型能够访问到最新的信息。例如，企业可以每天更新产品文档，"
        "让问答系统始终基于最新的产品信息回答用户问题。",
        body_style))
    story.append(Paragraph(
        "<b>2. 准确性高</b>：纯 LLM 容易出现\"幻觉\"问题，即编造看似合理但实际错误的信息。"
        "RAG 通过提供明确的参考来源，迫使模型基于事实回答，大大降低了幻觉的概率。"
        "在医疗、金融等对准确性要求极高的领域，这一点尤为重要。",
        body_style))
    story.append(Paragraph(
        "<b>3. 可解释性好</b>：RAG 系统可以展示回答所依据的参考片段，让用户知道答案来自哪里。"
        "这种可追溯性在法律、学术等领域非常有价值。用户可以验证信息来源，判断答案的可信度。",
        body_style))
    story.append(Paragraph(
        "<b>4. 成本可控</b>：与微调（Fine-tuning）相比，RAG 不需要重新训练模型，只需要更新知识库。"
        "这大大降低了知识更新的成本和周期。企业可以用很低的成本构建和维护专业领域的问答系统。",
        body_style))
    story.append(Paragraph(
        "<b>5. 隐私保护</b>：企业的内部文档不需要上传到模型训练平台，只需要在自己的服务器上构建向量库。"
        "敏感数据始终在企业掌控之中，避免了数据泄露的风险。这是很多企业选择 RAG 而非微调的重要原因。",
        body_style))

    story.append(PageBreak())

    story.append(Paragraph("第三章 RAG 的工作流程", heading_style))
    story.append(Paragraph(
        "一个完整的 RAG 系统通常包含以下五个核心步骤：",
        body_style))
    story.append(Paragraph(
        "<b>第一步：数据采集与预处理</b><br/>"
        "首先需要收集和整理知识库。这可能包括企业内部文档、技术手册、产品说明书、客服记录等。"
        "对于 PDF、Word、网页等不同格式的文档，需要使用相应的工具提取其中的文本内容。"
        "提取文本后，还需要进行清洗，去除无关的格式标记、页眉页脚等噪音数据。",
        body_style))
    story.append(Paragraph(
        "<b>第二步：文本分块（Chunking）</b><br/>"
        "将长文本切分为多个小块（Chunks）。分块的大小和策略会直接影响后续检索的质量。"
        "常见的分块策略包括：固定字符数分块、按段落分块、按语义分块等。"
        "分块时通常会设置一定的重叠（Overlap），避免重要的上下文信息被切割。"
        "本系统采用的是按段落合并的方式，默认每块约 500 字符，重叠 50 字符。",
        body_style))
    story.append(Paragraph(
        "<b>第三步：向量化（Embedding）</b><br/>"
        "使用 Embedding 模型将每个文本块转换为向量表示。向量是一组浮点数，"
        "它能够捕捉文本的语义信息。语义相似的文本在向量空间中的距离也会比较近。"
        "目前常用的 Embedding 模型包括 OpenAI 的 text-embedding 系列、"
        "HuggingFace 的 BGE 系列、Sentence-Transformers 等。",
        body_style))
    story.append(Paragraph(
        "<b>第四步：向量存储与索引</b><br/>"
        "将所有文本块的向量存入向量数据库（Vector Database）。向量数据库专门优化了高维向量的存储和检索，"
        "支持快速的相似度搜索。常见的向量数据库包括 FAISS、ChromaDB、Pinecone、Weaviate、Milvus 等。"
        "本系统使用的是 Meta 开源的 FAISS（Facebook AI Similarity Search）库。",
        body_style))
    story.append(Paragraph(
        "<b>第五步：检索与生成</b><br/>"
        "当用户提出问题时，系统首先将问题转换为向量，然后在向量数据库中检索最相似的 Top K 个文本块。"
        "这些文本块作为参考上下文，与用户的问题一起组装成 Prompt，发送给大语言模型。"
        "模型根据参考上下文生成回答，并可附上参考来源。",
        body_style))

    story.append(Paragraph("第四章 向量相似度计算", heading_style))
    story.append(Paragraph(
        "向量检索的核心是计算向量之间的相似度。常用的相似度度量方法有以下几种：",
        body_style))
    story.append(Paragraph(
        "<b>1. 余弦相似度（Cosine Similarity）</b><br/>"
        "衡量两个向量方向上的相似程度，取值范围 [-1, 1]。值越接近 1 表示越相似。"
        "余弦相似度对向量的长度不敏感，只关注方向。这是 NLP 领域最常用的相似度度量方法。",
        body_style))
    story.append(Paragraph(
        "<b>2. 欧氏距离（Euclidean Distance）</b><br/>"
        "计算向量空间中两点之间的直线距离。距离越小表示越相似。"
        "本系统使用的 FAISS IndexFlatL2 就是基于欧氏距离（L2 距离）的索引。"
        "当向量已经归一化时，L2 距离和余弦相似度是等价的。",
        body_style))
    story.append(Paragraph(
        "<b>3. 点积（Dot Product）</b><br/>"
        "两个向量对应维度相乘再求和。对于已经归一化的向量，点积等于余弦相似度。"
        "点积计算简单，但对向量长度敏感。",
        body_style))
    story.append(Paragraph(
        "为了提高检索效率，向量数据库通常会使用近似最近邻（ANN，Approximate Nearest Neighbor）算法，"
        "在牺牲少量精度的情况下，将检索速度提升几个数量级。常用的 ANN 算法包括："
        "HNSW（Hierarchical Navigable Small Worlds）、IVF（Inverted File）、"
        "PQ（Product Quantization）等。",
        body_style))

    story.append(PageBreak())

    story.append(Paragraph("第五章 RAG 的优化方向", heading_style))
    story.append(Paragraph(
        "基础的 RAG 系统往往存在检索准确率不高、上下文利用不充分等问题。"
        "可以从以下几个方向进行优化：",
        body_style))
    story.append(Paragraph(
        "<b>一、检索侧优化</b><br/>"
        "1. 混合检索：结合关键词检索（如 BM25）和向量检索，发挥各自优势。"
        "关键词检索擅长匹配精确术语，向量检索擅长匹配语义相似性。<br/>"
        "2. 查询重写（Query Rewriting）：使用 LLM 将用户的原始问题改写为更适合检索的查询语句，"
        "或者分解为多个子问题。<br/>"
        "3. 递归检索：先检索粗粒度的文档，再在相关文档内部检索细粒度的片段。<br/>"
        "4. 元数据过滤：在检索时结合时间、来源、作者等元数据进行过滤，缩小检索范围。<br/>"
        "5. 多向量表示：为每个文本块生成多个向量，如摘要向量、关键实体向量等，提高召回率。",
        body_style))
    story.append(Paragraph(
        "<b>二、生成侧优化</b><br/>"
        "1. 提示工程（Prompt Engineering）：精心设计 Prompt 模板，明确指示模型如何使用参考信息，"
        "如何处理冲突信息，如何标注引用来源。<br/>"
        "2. 链式推理（Chain-of-Thought）：引导模型逐步分析参考信息，形成推理过程。<br/>"
        "3. 自一致性（Self-Consistency）：多次采样生成多个答案，投票选出最优答案。<br/>"
        "4. 引用标注：要求模型在回答中标注每句话对应的参考片段，便于用户追溯验证。",
        body_style))
    story.append(Paragraph(
        "<b>三、数据侧优化</b><br/>"
        "1. 分块策略优化：根据文档类型选择合适的分块大小和重叠度。结构化文档可以利用标题、表格等结构信息。<br/>"
        "2. 内容清洗：去除噪声、格式标记、重复内容，确保知识库的质量。<br/>"
        "3. 元数据丰富：为每个文本块添加章节标题、页码、来源文档等元数据。<br/>"
        "4. 知识库更新：建立知识库的版本管理和增量更新机制。",
        body_style))
    story.append(Paragraph(
        "<b>四、评估与迭代</b><br/>"
        "建立 RAG 系统的评估体系，从检索质量和生成质量两个维度进行评估。"
        "检索质量指标包括：召回率（Recall@K）、精确率（Precision）、平均倒数排名（MRR）等。"
        "生成质量指标包括：答案准确性、完整性、相关性、忠实度（Faithfulness）等。"
        "通过持续评估发现系统的薄弱环节，有针对性地进行优化。",
        body_style))

    story.append(Paragraph("第六章 常见问题与解决方案", heading_style))
    story.append(Paragraph(
        "<b>Q1: 检索到的片段不相关怎么办？</b><br/>"
        "A: 可以尝试以下方法：1）优化分块策略，确保每个块语义完整；2）增加检索数量 K，"
        "然后使用重排（Rerank）模型对结果进行二次排序；3）优化 Embedding 模型，"
        "选择更适合中文或特定领域的 Embedding 模型；4）使用查询重写技术。",
        body_style))
    story.append(Paragraph(
        "<b>Q2: 答案太长超出上下文窗口怎么办？</b><br/>"
        "A: 可以：1）减少检索的片段数量；2）对检索到的多个片段进行摘要压缩；"
        "3）使用 Map-Reduce 模式，先让模型分别处理每个片段，再综合结果；"
        "4）选择支持更长上下文的模型，如 GPT-4 Turbo（128K）、Claude 3（200K）等。",
        body_style))
    story.append(Paragraph(
        "<b>Q3: 如何处理多个文档中的冲突信息？</b><br/>"
        "A: 在 Prompt 中明确指示模型：如果参考片段中存在冲突信息，应该全部列出，"
        "并标注各自的来源，让用户自行判断。同时可以考虑引入置信度评估机制，优先采用更权威来源的信息。",
        body_style))
    story.append(Paragraph(
        "<b>Q4: RAG 成本太高怎么办？</b><br/>"
        "A: 可以从多方面优化成本：1）使用本地部署的 Embedding 模型替代云服务；"
        "2）缓存常见问题的 Embedding 向量和答案；3）选择合适的模型，不是所有场景都需要 GPT-4；"
        "4）优化 Prompt 长度，减少不必要的 Token 消耗。",
        body_style))

    story.append(Spacer(1, 0.5 * inch))
    story.append(Paragraph("— 全文完 —", ParagraphStyle(
        'Ending', parent=body_style, alignment=1, textColor=colors.HexColor('#718096'))))

    doc.build(story)
    print(f"✅ 示例 PDF 已生成: {output_path}")
    return True


if __name__ == "__main__":
    Config.ensure_dirs()
    generate_sample_pdf()

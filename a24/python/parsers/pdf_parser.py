"""
PDF 文档解析器
"""
import os


class PDFParser:
    """PDF 文档解析器"""

    def __init__(self):
        self._initialized = False

    def _initialize(self):
        """延迟初始化"""
        if self._initialized:
            return

        try:
            import PyPDF2
            self._module = PyPDF2
            self._initialized = True
        except ImportError:
            print("[PDFParser] PyPDF2 not available")
            self._initialized = False

    def parse(self, file_path: str) -> str:
        """解析 PDF 文档"""
        if not self._initialized:
            self._initialize()

        if not os.path.exists(file_path):
            return f"File not found: {file_path}"

        if hasattr(self, '_module'):
            try:
                with open(file_path, 'rb') as f:
                    reader = self._module.PdfReader(f)
                    text = ''
                    for page in reader.pages:
                        text += page.extract_text() + '\n'
                    return text
            except Exception as e:
                return f"Error parsing PDF: {str(e)}"
        else:
            # Mock parsing for development
            return self._mock_parse(file_path)

    def _mock_parse(self, file_path: str) -> str:
        """模拟解析"""
        filename = os.path.basename(file_path)
        return f"""这是文档「{filename}」的模拟内容。

企业级离线 AI 助手核心特性：

1. 数据安全
所有推理过程在本地完成，数据不出内网，确保企业数据安全。

2. GPU 加速
支持 CUDA 加速推理，提供快速响应体验。

3. 知识库检索
支持上传 PDF、Word、TXT 等文档，构建本地知识库，实现智能问答。

4. 多模型支持
支持多种 GGUF 格式的大语言模型。"""

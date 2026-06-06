"""
Word 文档解析器
"""
import os


class DOCXParser:
    """Word 文档解析器"""

    def __init__(self):
        self._initialized = False

    def _initialize(self):
        """延迟初始化"""
        if self._initialized:
            return

        try:
            from docx import Document
            self._module = Document
            self._initialized = True
        except ImportError:
            print("[DOCXParser] python-docx not available")
            self._initialized = False

    def parse(self, file_path: str) -> str:
        """解析 Word 文档"""
        if not self._initialized:
            self._initialize()

        if not os.path.exists(file_path):
            return f"File not found: {file_path}"

        if hasattr(self, '_module'):
            try:
                doc = self._module(file_path)
                text = ''
                for para in doc.paragraphs:
                    text += para.text + '\n'
                return text
            except Exception as e:
                return f"Error parsing DOCX: {str(e)}"
        else:
            return self._mock_parse(file_path)

    def _mock_parse(self, file_path: str) -> str:
        """模拟解析"""
        filename = os.path.basename(file_path)
        return f"""这是 Word 文档「{filename}」的模拟内容。

技术架构说明：

本系统采用三级进程架构：

1. 渲染进程（React）
负责用户界面展示和交互，包括聊天界面、知识库管理、模型配置等页面。

2. Electron 主进程（Node.js）
负责窗口管理、文件系统操作、IPC 通信、FFI 调用 C++ DLL、Socket 连接 Python 子进程。

3. Python RAG 子进程
负责文档解析、文本分块、Embedding 生成、向量数据库操作。"""

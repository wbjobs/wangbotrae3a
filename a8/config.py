import os
from dotenv import load_dotenv

load_dotenv()


class Config:
    OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
    OPENAI_API_BASE = os.getenv("OPENAI_API_BASE", "https://api.openai.com/v1")
    OPENAI_EMBEDDING_MODEL = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
    OPENAI_CHAT_MODEL = os.getenv("OPENAI_CHAT_MODEL", "gpt-3.5-turbo")

    CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "500"))
    CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "50"))
    TOP_K = int(os.getenv("TOP_K", "3"))

    DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
    STORAGE_DIR = os.path.join(os.path.dirname(__file__), "storage")

    FAISS_INDEX_FILE = os.path.join(STORAGE_DIR, "faiss_index.bin")
    CHUNKS_FILE = os.path.join(STORAGE_DIR, "chunks.json")

    @classmethod
    def ensure_dirs(cls):
        os.makedirs(cls.DATA_DIR, exist_ok=True)
        os.makedirs(cls.STORAGE_DIR, exist_ok=True)

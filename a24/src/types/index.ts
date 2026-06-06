export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ModelInfo {
  id: string;
  name: string;
  path: string;
  size: string;
  quant: string;
  loaded: boolean;
}

export interface GPUStatus {
  memoryUsed: number;
  memoryTotal: number;
  temperature: number;
  gpuCount?: number;
  modelLoaded?: boolean;
  timestamp?: number;
}

export interface DocumentInfo {
  id: string;
  name: string;
  filePath: string;
  fileSize: number;
  status: 'processing' | 'completed' | 'error';
  chunkCount: number;
  createdAt: number;
  progress: number;
}

export interface SearchResult {
  content: string;
  source: string;
  score: number;
}

export interface AppSettings {
  modelPath: string;
  knowledgePath: string;
  useRAG: boolean;
  theme: 'light' | 'dark';
}

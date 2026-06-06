import type { Conversation, ChatMessage, ModelInfo, GPUStatus, DocumentInfo, SearchResult } from '../types';
import type { MessageStartData, TokenData, GenerationCancelledData, WarmupStatus, WarmupConfig } from '../types/electron';

const isElectron = () => typeof window !== 'undefined' && window.electronAPI;

export const chatAPI = {
  getConversations: async (): Promise<Conversation[]> => {
    if (isElectron()) {
      return window.electronAPI.chat.getConversations();
    }
    return [];
  },

  getConversation: async (id: string): Promise<Conversation | null> => {
    if (isElectron()) {
      return window.electronAPI.chat.getConversation(id);
    }
    return null;
  },

  createConversation: async (): Promise<Conversation> => {
    if (isElectron()) {
      return window.electronAPI.chat.createConversation();
    }
    return {
      id: `conv_${Date.now()}`,
      title: '新对话',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  },

  deleteConversation: async (id: string): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.chat.deleteConversation(id);
    }
    return true;
  },

  renameConversation: async (id: string, title: string): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.chat.renameConversation(id, title);
    }
    return true;
  },

  sendMessage: async (conversationId: string, message: string, useRAG: boolean): Promise<ChatMessage> => {
    if (isElectron()) {
      return window.electronAPI.chat.sendMessage(conversationId, message, useRAG);
    }
    return {
      id: `msg_${Date.now()}`,
      role: 'assistant',
      content: 'Mock response',
      timestamp: Date.now()
    };
  },

  cancelGeneration: async (conversationId: string): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.chat.cancelGeneration(conversationId);
    }
    return true;
  },

  cancelAllGenerations: async (): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.chat.cancelAllGenerations();
    }
    return true;
  },

  onMessageStart: (callback: (data: MessageStartData) => void) => {
    if (isElectron()) {
      window.electronAPI.chat.onMessageStart(callback);
    }
  },

  onToken: (callback: (data: TokenData) => void) => {
    if (isElectron()) {
      window.electronAPI.chat.onToken(callback);
    }
  },

  onMessageEnd: (callback: (data: MessageStartData) => void) => {
    if (isElectron()) {
      window.electronAPI.chat.onMessageEnd(callback);
    }
  },

  onGenerationCancelled: (callback: (data: GenerationCancelledData) => void) => {
    if (isElectron()) {
      window.electronAPI.chat.onGenerationCancelled(callback);
    }
  },

  removeListeners: () => {
    if (isElectron()) {
      window.electronAPI.chat.removeListeners();
    }
  }
};

export const knowledgeAPI = {
  getDocuments: async (): Promise<DocumentInfo[]> => {
    if (isElectron()) {
      return window.electronAPI.knowledge.getDocuments();
    }
    return [];
  },

  uploadDocument: async (): Promise<DocumentInfo | null> => {
    if (isElectron()) {
      return window.electronAPI.knowledge.uploadDocument();
    }
    return null;
  },

  deleteDocument: async (docId: string): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.knowledge.deleteDocument(docId);
    }
    return true;
  },

  search: async (query: string, topK: number = 5): Promise<SearchResult[]> => {
    if (isElectron()) {
      return window.electronAPI.knowledge.search(query, topK);
    }
    return [];
  },

  onUploadStatus: (callback: (status: DocumentInfo) => void) => {
    if (isElectron()) {
      window.electronAPI.knowledge.onUploadStatus(callback);
    }
  }
};

export const modelAPI = {
  getList: async (): Promise<ModelInfo[]> => {
    if (isElectron()) {
      return window.electronAPI.model.getList();
    }
    return [
      {
        id: 'model-1',
        name: 'Llama-3-8B-Instruct-GGUF',
        path: './models/llama-3-8b-instruct-q4_0.gguf',
        size: '5.2 GB',
        quant: 'Q4_0',
        loaded: false
      }
    ];
  },

  load: async (modelId: string): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.model.load(modelId);
    }
    return true;
  },

  unload: async (): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.model.unload();
    }
    return true;
  },

  getGPUStatus: async (): Promise<GPUStatus> => {
    if (isElectron()) {
      return window.electronAPI.model.getGPUStatus();
    }
    return {
      memoryUsed: 4096,
      memoryTotal: 24576,
      temperature: 65
    };
  },

  getGPUCount: async (): Promise<number> => {
    if (isElectron()) {
      return window.electronAPI.model.getGPUCount();
    }
    return 1;
  },

  warmup: async (modelId?: string): Promise<boolean> => {
    if (isElectron()) {
      return window.electronAPI.model.warmup(modelId);
    }
    return true;
  },

  getWarmupStatus: async (): Promise<{ inProgress: boolean; config: WarmupConfig }> => {
    if (isElectron()) {
      return window.electronAPI.model.getWarmupStatus();
    }
    return {
      inProgress: false,
      config: { autoWarmup: true, defaultModelId: null }
    };
  },

  setWarmupConfig: async (config: Partial<WarmupConfig>): Promise<WarmupConfig> => {
    if (isElectron()) {
      return window.electronAPI.model.setWarmupConfig(config);
    }
    return { autoWarmup: true, defaultModelId: null, ...config };
  },

  getDetailedGPUStatus: async (): Promise<GPUStatus> => {
    if (isElectron()) {
      return window.electronAPI.model.getDetailedGPUStatus();
    }
    return {
      memoryUsed: 4096,
      memoryTotal: 24576,
      temperature: 65,
      gpuCount: 1,
      modelLoaded: false,
      timestamp: Date.now()
    };
  },

  onGPUStatus: (callback: (status: GPUStatus) => void) => {
    if (isElectron()) {
      window.electronAPI.model.onGPUStatus(callback);
    }
  },

  onWarmupStatus: (callback: (status: WarmupStatus) => void) => {
    if (isElectron()) {
      window.electronAPI.model.onWarmupStatus(callback);
    }
  }
};

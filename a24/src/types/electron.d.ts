export interface MessageStartData {
  conversationId: string;
  messageId: string;
  taskId?: string;
}

export interface TokenData extends MessageStartData {
  token: string;
}

export interface GenerationCancelledData {
  conversationId: string;
}

export interface GPUStatus {
  memoryUsed: number;
  memoryTotal: number;
  temperature: number;
  gpuCount?: number;
  modelLoaded?: boolean;
  timestamp?: number;
}

export interface WarmupStatus {
  status: 'starting' | 'loading' | 'verifying' | 'completed' | 'error';
  progress: number;
  message: string;
  modelId?: string;
  modelName?: string;
  gpuStatus?: GPUStatus;
}

export interface WarmupConfig {
  autoWarmup: boolean;
  defaultModelId: string | null;
}

export interface ElectronAPI {
  chat: {
    getConversations: () => Promise<any[]>;
    getConversation: (id: string) => Promise<any | null>;
    createConversation: () => Promise<any>;
    deleteConversation: (id: string) => Promise<boolean>;
    renameConversation: (id: string, title: string) => Promise<boolean>;
    sendMessage: (conversationId: string, message: string, useRAG: boolean) => Promise<any>;
    cancelGeneration: (conversationId: string) => Promise<boolean>;
    cancelAllGenerations: () => Promise<boolean>;
    onMessageStart: (callback: (data: MessageStartData) => void) => void;
    onToken: (callback: (data: TokenData) => void) => void;
    onMessageEnd: (callback: (data: MessageStartData) => void) => void;
    onGenerationCancelled: (callback: (data: GenerationCancelledData) => void) => void;
    removeListeners: () => void;
  };
  knowledge: {
    getDocuments: () => Promise<any[]>;
    uploadDocument: () => Promise<any | null>;
    deleteDocument: (docId: string) => Promise<boolean>;
    search: (query: string, topK: number) => Promise<any[]>;
    onUploadStatus: (callback: (status: any) => void) => void;
  };
  model: {
    getList: () => Promise<any[]>;
    load: (modelId: string) => Promise<boolean>;
    unload: () => Promise<boolean>;
    getGPUStatus: () => Promise<GPUStatus>;
    getGPUCount: () => Promise<number>;
    warmup: (modelId?: string) => Promise<boolean>;
    getWarmupStatus: () => Promise<{ inProgress: boolean; config: WarmupConfig }>;
    setWarmupConfig: (config: Partial<WarmupConfig>) => Promise<WarmupConfig>;
    getDetailedGPUStatus: () => Promise<GPUStatus>;
    onGPUStatus: (callback: (status: GPUStatus) => void) => void;
    onWarmupStatus: (callback: (status: WarmupStatus) => void) => void;
  };
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

export {};

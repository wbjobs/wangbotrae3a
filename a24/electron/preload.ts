import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  chat: {
    getConversations: () => ipcRenderer.invoke('chat:getConversations'),
    getConversation: (id: string) => ipcRenderer.invoke('chat:getConversation', id),
    createConversation: () => ipcRenderer.invoke('chat:createConversation'),
    deleteConversation: (id: string) => ipcRenderer.invoke('chat:deleteConversation', id),
    renameConversation: (id: string, title: string) =>
      ipcRenderer.invoke('chat:renameConversation', id, title),
    sendMessage: (conversationId: string, message: string, useRAG: boolean) =>
      ipcRenderer.invoke('chat:sendMessage', conversationId, message, useRAG),
    cancelGeneration: (conversationId: string) =>
      ipcRenderer.invoke('chat:cancelGeneration', conversationId),
    cancelAllGenerations: () =>
      ipcRenderer.invoke('chat:cancelAllGenerations'),
    onMessageStart: (callback: (data: any) => void) =>
      ipcRenderer.on('chat:messageStart', (_, data) => callback(data)),
    onToken: (callback: (data: any) => void) =>
      ipcRenderer.on('chat:token', (_, data) => callback(data)),
    onMessageEnd: (callback: (data: any) => void) =>
      ipcRenderer.on('chat:messageEnd', (_, data) => callback(data)),
    onGenerationCancelled: (callback: (data: any) => void) =>
      ipcRenderer.on('chat:generationCancelled', (_, data) => callback(data)),
    removeListeners: () => {
      ipcRenderer.removeAllListeners('chat:messageStart');
      ipcRenderer.removeAllListeners('chat:token');
      ipcRenderer.removeAllListeners('chat:messageEnd');
      ipcRenderer.removeAllListeners('chat:generationCancelled');
    }
  },
  knowledge: {
    getDocuments: () => ipcRenderer.invoke('knowledge:getDocuments'),
    uploadDocument: () => ipcRenderer.invoke('knowledge:uploadDocument'),
    deleteDocument: (docId: string) => ipcRenderer.invoke('knowledge:deleteDocument', docId),
    search: (query: string, topK: number) => ipcRenderer.invoke('knowledge:search', query, topK),
    onUploadStatus: (callback: (status: any) => void) =>
      ipcRenderer.on('knowledge:uploadStatus', (_, status) => callback(status))
  },
  model: {
    getList: () => ipcRenderer.invoke('model:getList'),
    load: (modelId: string) => ipcRenderer.invoke('model:load', modelId),
    unload: () => ipcRenderer.invoke('model:unload'),
    getGPUStatus: () => ipcRenderer.invoke('model:getGPUStatus'),
    getGPUCount: () => ipcRenderer.invoke('model:getGPUCount'),
    warmup: (modelId?: string) => ipcRenderer.invoke('model:warmup', modelId),
    getWarmupStatus: () => ipcRenderer.invoke('model:getWarmupStatus'),
    setWarmupConfig: (config: any) => ipcRenderer.invoke('model:setWarmupConfig', config),
    getDetailedGPUStatus: () => ipcRenderer.invoke('model:getDetailedGPUStatus'),
    onGPUStatus: (callback: (status: any) => void) =>
      ipcRenderer.on('model:gpuStatus', (_, status) => callback(status)),
    onWarmupStatus: (callback: (status: any) => void) =>
      ipcRenderer.on('model:warmupStatus', (_, status) => callback(status))
  }
});

export type ElectronAPI = typeof window.electronAPI;

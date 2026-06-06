import { create } from 'zustand';
import type { Conversation, ChatMessage } from '../types';
import { chatAPI } from '../ipc/renderer';

interface ChatState {
  conversations: Conversation[];
  currentConversationId: string | null;
  isLoading: boolean;
  isStreaming: boolean;
  streamingMessageId: string | null;

  initConversations: () => Promise<void>;
  createConversation: () => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  selectConversation: (id: string) => void;
  sendMessage: (message: string, useRAG: boolean) => Promise<void>;
  cancelGeneration: () => Promise<void>;
  appendToken: (conversationId: string, messageId: string, token: string) => void;
  setStreamingMessage: (messageId: string | null) => void;
  setIsStreaming: (isStreaming: boolean) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  currentConversationId: null,
  isLoading: false,
  isStreaming: false,
  streamingMessageId: null,

  initConversations: async () => {
    const convs = await chatAPI.getConversations();
    set({ conversations: convs });
  },

  createConversation: async () => {
    const newConv = await chatAPI.createConversation();
    set((state) => ({
      conversations: [newConv, ...state.conversations],
      currentConversationId: newConv.id
    }));
  },

  deleteConversation: async (id: string) => {
    await chatAPI.deleteConversation(id);
    set((state) => ({
      conversations: state.conversations.filter((c) => c.id !== id),
      currentConversationId: state.currentConversationId === id ? null : state.currentConversationId
    }));
  },

  renameConversation: async (id: string, title: string) => {
    await chatAPI.renameConversation(id, title);
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, title } : c
      )
    }));
  },

  selectConversation: (id: string) => {
    set({ currentConversationId: id });
  },

  sendMessage: async (message: string, useRAG: boolean) => {
    const { currentConversationId, conversations } = get();

    let convId = currentConversationId;
    if (!convId) {
      const newConv = await chatAPI.createConversation();
      set((state) => ({
        conversations: [newConv, ...state.conversations],
        currentConversationId: newConv.id
      }));
      convId = newConv.id;
    }

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}`,
      role: 'user',
      content: message,
      timestamp: Date.now()
    };

    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === convId
          ? { ...c, messages: [...c.messages, userMessage], updatedAt: Date.now() }
          : c
      ),
      isLoading: true,
      isStreaming: true
    }));

    await chatAPI.sendMessage(convId, message, useRAG);

    set({ isLoading: false, isStreaming: false });
  },

  cancelGeneration: async () => {
    const { currentConversationId, isStreaming } = get();
    if (!currentConversationId || !isStreaming) return;

    const cancelled = await chatAPI.cancelGeneration(currentConversationId);
    if (cancelled) {
      set({ isLoading: false, isStreaming: false });
    }
  },

  appendToken: (conversationId: string, messageId: string, token: string) => {
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;

        const existingMsg = c.messages.find((m) => m.id === messageId);
        if (existingMsg) {
          return {
            ...c,
            messages: c.messages.map((m) =>
              m.id === messageId ? { ...m, content: m.content + token } : m
            ),
            updatedAt: Date.now()
          };
        } else {
          const newMessage: ChatMessage = {
            id: messageId,
            role: 'assistant',
            content: token,
            timestamp: Date.now()
          };
          return {
            ...c,
            messages: [...c.messages, newMessage],
            updatedAt: Date.now()
          };
        }
      })
    }));
  },

  setStreamingMessage: (messageId: string | null) => {
    set({ streamingMessageId: messageId });
  },

  setIsStreaming: (isStreaming: boolean) => {
    set({ isStreaming });
  }
}));

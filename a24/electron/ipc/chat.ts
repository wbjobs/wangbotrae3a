import { ipcMain } from 'electron';
import type { Conversation, ChatMessage } from '../types.js';
import { cudaInference } from '../ffi/cudaInference.js';
import { pythonBridge } from '../services/pythonBridge.js';

const conversations: Map<string, Conversation> = new Map();
const activeInferences: Map<string, string> = new Map();

export function setupChatIPC(mainWindow: any): void {
  ipcMain.handle('chat:getConversations', () => {
    return Array.from(conversations.values());
  });

  ipcMain.handle('chat:getConversation', (_, id: string) => {
    return conversations.get(id) || null;
  });

  ipcMain.handle('chat:createConversation', () => {
    const id = `conv_${Date.now()}`;
    const conversation: Conversation = {
      id,
      title: '新对话',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    conversations.set(id, conversation);
    return conversation;
  });

  ipcMain.handle('chat:deleteConversation', (_, id: string) => {
    const taskId = activeInferences.get(id);
    if (taskId) {
      cudaInference.cancelInference(taskId);
      activeInferences.delete(id);
    }
    return conversations.delete(id);
  });

  ipcMain.handle('chat:renameConversation', (_, id: string, title: string) => {
    const conversation = conversations.get(id);
    if (conversation) {
      conversation.title = title;
      conversation.updatedAt = Date.now();
      return true;
    }
    return false;
  });

  ipcMain.handle('chat:sendMessage', async (
    _,
    conversationId: string,
    message: string,
    useRAG: boolean
  ) => {
    let conversation = conversations.get(conversationId);
    if (!conversation) {
      conversation = {
        id: conversationId,
        title: message.slice(0, 20),
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      conversations.set(conversationId, conversation);
    }

    const userMessage: ChatMessage = {
      id: `msg_${Date.now()}`,
      role: 'user',
      content: message,
      timestamp: Date.now()
    };
    conversation.messages.push(userMessage);

    let context = message;
    if (useRAG) {
      try {
        const results = await pythonBridge.searchKnowledge(message, 3);
        if (results.length > 0) {
          const contextDocs = results.map(r => r.content).join('\n\n');
          context = `参考文档：\n${contextDocs}\n\n用户问题：${message}`;
        }
      } catch (err) {
        console.error('RAG search failed:', err);
      }
    }

    const assistantMessage: ChatMessage = {
      id: `msg_${Date.now() + 1}`,
      role: 'assistant',
      content: '',
      timestamp: Date.now()
    };
    conversation.messages.push(assistantMessage);

    const taskId = `task_${conversationId}_${Date.now()}`;
    activeInferences.set(conversationId, taskId);

    mainWindow.webContents.send('chat:messageStart', {
      conversationId,
      messageId: assistantMessage.id,
      taskId
    });

    try {
      await cudaInference.inferStream(
        context,
        {
          maxTokens: 2048,
          temperature: 0.7,
          topP: 0.9
        },
        (token: string) => {
          assistantMessage.content += token;
          mainWindow.webContents.send('chat:token', {
            conversationId,
            messageId: assistantMessage.id,
            token
          });
        },
        taskId
      );
    } finally {
      activeInferences.delete(conversationId);
    }

    conversation.updatedAt = Date.now();
    if (conversation.messages.length === 2) {
      conversation.title = message.slice(0, 30) + (message.length > 30 ? '...' : '');
    }

    mainWindow.webContents.send('chat:messageEnd', {
      conversationId,
      messageId: assistantMessage.id
    });

    return assistantMessage;
  });

  ipcMain.handle('chat:cancelGeneration', (_, conversationId: string) => {
    const taskId = activeInferences.get(conversationId);
    if (taskId) {
      const cancelled = cudaInference.cancelInference(taskId);
      if (cancelled) {
        activeInferences.delete(conversationId);
        mainWindow.webContents.send('chat:generationCancelled', {
          conversationId
        });
      }
      return cancelled;
    }
    return false;
  });

  ipcMain.handle('chat:cancelAllGenerations', () => {
    const conversationIds = Array.from(activeInferences.keys());
    cudaInference.cancelAllInferences();
    activeInferences.clear();
    
    for (const convId of conversationIds) {
      mainWindow.webContents.send('chat:generationCancelled', {
        conversationId: convId
      });
    }
    return true;
  });
}

import { useEffect, useRef } from 'react';
import { ConversationSidebar } from '../components/chat/ConversationSidebar';
import { MessageBubble } from '../components/chat/MessageBubble';
import { ChatInput } from '../components/chat/ChatInput';
import { useChatStore } from '../store/chatStore';
import { chatAPI } from '../ipc/renderer';
import { Bot } from 'lucide-react';

export function ChatPage() {
  const {
    conversations,
    currentConversationId,
    isLoading,
    isStreaming,
    streamingMessageId,
    sendMessage,
    cancelGeneration,
    appendToken,
    setStreamingMessage,
    setIsStreaming,
    initConversations
  } = useChatStore();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const currentConversation = conversations.find((c) => c.id === currentConversationId);

  useEffect(() => {
    initConversations();
  }, []);

  useEffect(() => {
    chatAPI.onMessageStart((data) => {
      setStreamingMessage(data.messageId);
      setIsStreaming(true);
    });

    chatAPI.onToken((data) => {
      appendToken(data.conversationId, data.messageId, data.token);
    });

    chatAPI.onMessageEnd((data) => {
      setStreamingMessage(null);
      setIsStreaming(false);
    });

    chatAPI.onGenerationCancelled((data) => {
      setStreamingMessage(null);
      setIsStreaming(false);
    });

    return () => {
      chatAPI.removeListeners();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentConversation?.messages, streamingMessageId]);

  const handleSendMessage = (message: string, useRAG: boolean) => {
    sendMessage(message, useRAG);
  };

  const handleCancelGeneration = () => {
    cancelGeneration();
  };

  return (
    <div className="flex h-screen bg-gray-950">
      <ConversationSidebar />

      <div className="flex-1 flex flex-col">
        {!currentConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400">
            <Bot size={64} className="mb-4 text-gray-600" />
            <h2 className="text-xl font-medium mb-2">开始新对话</h2>
            <p className="text-sm">选择左侧对话或开始新的对话</p>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-4xl mx-auto space-y-4">
                {currentConversation.messages.length === 0 ? (
                  <div className="text-center py-12 text-gray-500">
                    <p className="text-lg">有什么可以帮助您的？</p>
                  </div>
                ) : (
                  currentConversation.messages.map((msg) => (
                    <MessageBubble
                      key={msg.id}
                      message={msg}
                      isStreaming={msg.id === streamingMessageId}
                    />
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>
            </div>

            <ChatInput
              onSend={handleSendMessage}
              onCancel={handleCancelGeneration}
              disabled={isLoading && !isStreaming}
              isStreaming={isStreaming}
            />
          </>
        )}
      </div>
    </div>
  );
}

import { useState, KeyboardEvent } from 'react';
import { Send, Database, DatabaseZap, Square } from 'lucide-react';

interface ChatInputProps {
  onSend: (message: string, useRAG: boolean) => void;
  onCancel?: () => void;
  disabled?: boolean;
  isStreaming?: boolean;
}

export function ChatInput({ onSend, onCancel, disabled, isStreaming }: ChatInputProps) {
  const [message, setMessage] = useState('');
  const [useRAG, setUseRAG] = useState(true);

  const handleSend = () => {
    if (message.trim() && !disabled && !isStreaming) {
      onSend(message.trim(), useRAG);
      setMessage('');
    }
  };

  const handleCancel = () => {
    if (onCancel && isStreaming) {
      onCancel();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (isStreaming) {
        handleCancel();
      } else {
        handleSend();
      }
    }
  };

  return (
    <div className="p-4 border-t border-gray-700 bg-gray-900">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-end gap-3 bg-gray-800 rounded-xl p-2 border border-gray-700 focus-within:border-blue-500 transition-colors">
          <button
            onClick={() => setUseRAG(!useRAG)}
            className={`p-2 rounded-lg transition-colors ${
              useRAG
                ? 'bg-blue-600 text-white'
                : 'bg-gray-700 text-gray-400 hover:bg-gray-600'
            }`}
            title={useRAG ? '知识库检索已启用' : '知识库检索已禁用'}
            disabled={isStreaming}
          >
            {useRAG ? <DatabaseZap size={20} /> : <Database size={20} />}
          </button>

          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isStreaming ? '生成中... 按 Enter 停止' : '输入消息... (Shift+Enter 换行)'}
            rows={1}
            className="flex-1 bg-transparent text-white placeholder-gray-500 outline-none resize-none max-h-32 py-2"
            style={{ minHeight: '24px' }}
            disabled={disabled}
          />

          {isStreaming ? (
            <button
              onClick={handleCancel}
              className="p-2 rounded-lg bg-red-600 hover:bg-red-700 text-white transition-colors animate-pulse"
              title="停止生成"
            >
              <Square size={20} fill="currentColor" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!message.trim() || disabled}
              className={`p-2 rounded-lg transition-colors ${
                message.trim() && !disabled
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-gray-700 text-gray-500 cursor-not-allowed'
              }`}
            >
              <Send size={20} />
            </button>
          )}
        </div>

        <div className="mt-2 text-xs text-gray-500 text-center">
          {isStreaming 
            ? 'AI 正在生成回答，点击停止按钮或按 Enter 可取消' 
            : useRAG 
              ? '已启用知识库检索' 
              : '未启用知识库检索'}
        </div>
      </div>
    </div>
  );
}

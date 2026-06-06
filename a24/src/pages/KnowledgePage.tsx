import { useEffect, useState } from 'react';
import { Upload, Trash2, FileText, Search, Clock, CheckCircle, AlertCircle } from 'lucide-react';
import type { DocumentInfo, SearchResult } from '../types';
import { knowledgeAPI } from '../ipc/renderer';

export function KnowledgePage() {
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    loadDocuments();

    knowledgeAPI.onUploadStatus((status) => {
      setDocuments((prev) =>
        prev.map((d) => (d.id === status.id ? { ...d, ...status } : d))
      );
    });
  }, []);

  const loadDocuments = async () => {
    const docs = await knowledgeAPI.getDocuments();
    setDocuments(docs);
  };

  const handleUpload = async () => {
    setIsUploading(true);
    const result = await knowledgeAPI.uploadDocument();
    if (result) {
      setDocuments((prev) => [result, ...prev]);
    }
    setIsUploading(false);
  };

  const handleDelete = async (docId: string) => {
    await knowledgeAPI.deleteDocument(docId);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;

    setIsSearching(true);
    const results = await knowledgeAPI.search(searchQuery, 5);
    setSearchResults(results);
    setIsSearching(false);
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle size={16} className="text-green-400" />;
      case 'processing':
        return <Clock size={16} className="text-yellow-400 animate-spin" />;
      case 'error':
        return <AlertCircle size={16} className="text-red-400" />;
      default:
        return <Clock size={16} className="text-gray-400" />;
    }
  };

  return (
    <div className="min-h-screen bg-gray-950 p-8">
      <div className="max-w-6xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white mb-2">知识库管理</h1>
          <p className="text-gray-400">上传文档并管理您的本地知识库</p>
        </div>

        <div className="bg-gray-900 rounded-xl p-6 mb-8 border border-gray-800">
          <h2 className="text-lg font-semibold text-white mb-4">检索测试</h2>
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                placeholder="输入检索查询..."
                className="w-full pl-10 pr-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>
            <button
              onClick={handleSearch}
              disabled={isSearching || !searchQuery.trim()}
              className="px-6 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg transition-colors font-medium"
            >
              {isSearching ? '检索中...' : '检索'}
            </button>
          </div>

          {searchResults.length > 0 && (
            <div className="mt-6 space-y-3">
              <h3 className="text-sm font-medium text-gray-400">检索结果：</h3>
              {searchResults.map((result, index) => (
                <div
                  key={index}
                  className="p-4 bg-gray-800 rounded-lg border border-gray-700"
                >
                  <div className="flex justify-between items-start mb-2">
                    <span className="text-sm text-blue-400 font-medium">
                      {result.source}
                    </span>
                    <span className="text-xs text-gray-500">
                      相似度: {(result.score * 100).toFixed(1)}%
                    </span>
                  </div>
                  <p className="text-gray-300 text-sm">{result.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold text-white">文档列表</h2>
          <button
            onClick={handleUpload}
            disabled={isUploading}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-700 text-white rounded-lg transition-colors font-medium"
          >
            <Upload size={18} />
            {isUploading ? '上传中...' : '上传文档'}
          </button>
        </div>

        {documents.length === 0 ? (
          <div className="bg-gray-900 rounded-xl p-12 text-center border border-gray-800">
            <FileText size={48} className="mx-auto mb-4 text-gray-600" />
            <p className="text-gray-400 mb-2">暂无文档</p>
            <p className="text-gray-500 text-sm">点击上方按钮上传文档到知识库</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="bg-gray-900 rounded-xl p-4 border border-gray-800 hover:border-gray-700 transition-colors group"
              >
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-gray-800 rounded-lg">
                    <FileText size={24} className="text-blue-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-white font-medium truncate">
                      {doc.name}
                    </h3>
                    <div className="flex items-center gap-2 mt-1 text-sm text-gray-500">
                      {getStatusIcon(doc.status)}
                      <span>
                        {doc.status === 'completed'
                          ? `${doc.chunkCount} 个分块`
                          : doc.status === 'processing'
                          ? `处理中 ${doc.progress}%`
                          : '处理失败'}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDelete(doc.id)}
                    className="p-2 opacity-0 group-hover:opacity-100 hover:bg-red-900/30 rounded transition-all"
                  >
                    <Trash2 size={16} className="text-red-400" />
                  </button>
                </div>

                {doc.status === 'processing' && (
                  <div className="mt-3">
                    <div className="h-1 bg-gray-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all duration-300"
                        style={{ width: `${doc.progress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

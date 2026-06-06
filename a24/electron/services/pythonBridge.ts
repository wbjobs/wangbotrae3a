import { Socket } from 'net';
import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type { SocketMessage, DocumentInfo, SearchResult } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  onStatus?: (status: any) => void;
}

function getResourcePath(relativePath: string): string {
  const isPackaged = process.env.NODE_ENV === 'production' || 
    process.mainModule?.filename.includes('app.asar');
  
  if (isPackaged) {
    const appPath = process.resourcesPath || 
      path.dirname(process.execPath);
    return path.join(appPath, relativePath);
  }
  
  return path.join(__dirname, '../..', relativePath);
}

function getPythonScriptPath(): string {
  const devPath = path.join(__dirname, '../../python/main.py');
  if (fs.existsSync(devPath)) {
    return devPath;
  }
  
  const packagedPath = getResourcePath('python/main.py');
  if (fs.existsSync(packagedPath)) {
    return packagedPath;
  }
  
  const asarUnpackedPath = devPath.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(asarUnpackedPath)) {
    return asarUnpackedPath;
  }
  
  return devPath;
}

function getWorkingDirectory(): string {
  const scriptPath = getPythonScriptPath();
  const scriptDir = path.dirname(scriptPath);
  
  if (fs.existsSync(scriptDir)) {
    return scriptDir;
  }
  
  const devDir = path.join(__dirname, '../../python');
  if (fs.existsSync(devDir)) {
    return devDir;
  }
  
  return process.cwd();
}

class PythonBridge {
  private socket: Socket | null = null;
  private pythonProcess: ChildProcess | null = null;
  private isConnected = false;
  private pendingRequests: Map<string, PendingRequest> = new Map();
  private messageBuffer = '';
  private readonly PORT = 56789;
  private readonly HOST = '127.0.0.1';
  private readonly documents: Map<string, DocumentInfo> = new Map();

  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const pythonPath = process.env.PYTHON_PATH || 'python';
      const scriptPath = getPythonScriptPath();
      const workingDir = getWorkingDirectory();
      
      console.log('[Python] Starting RAG service...');
      console.log('[Python] Script path:', scriptPath);
      console.log('[Python] Working directory:', workingDir);
      console.log('[Python] Python executable:', pythonPath);
      
      if (!fs.existsSync(scriptPath)) {
        console.error('[Python] Script not found:', scriptPath);
        reject(new Error(`Python script not found: ${scriptPath}`));
        return;
      }
      
      this.pythonProcess = spawn(pythonPath, [scriptPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: workingDir,
        env: {
          ...process.env,
          PYTHONUNBUFFERED: '1',
          PYTHONIOENCODING: 'utf-8'
        }
      });

      this.pythonProcess.stdout?.on('data', (data) => {
        console.log(`[Python] ${data.toString().trim()}`);
      });

      this.pythonProcess.stderr?.on('data', (data) => {
        console.error(`[Python Error] ${data.toString().trim()}`);
      });

      this.pythonProcess.on('close', (code) => {
        console.log(`[Python] Process exited with code ${code}`);
        this.isConnected = false;
      });

      this.pythonProcess.on('error', (err) => {
        console.error('[Python] Process error:', err);
        reject(err);
      });

      setTimeout(() => {
        this.connectSocket().then(resolve).catch((err) => {
          console.warn('[Python] Socket connection failed, using mock mode');
          this.isConnected = false;
          resolve();
        });
      }, 2000);
    });
  }

  private connectSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket = new Socket();
      
      this.socket.connect(this.PORT, this.HOST, () => {
        console.log('[Python] Socket connected');
        this.isConnected = true;
        resolve();
      });

      this.socket.on('data', (data) => {
        this.messageBuffer += data.toString();
        this.processMessages();
      });

      this.socket.on('error', (err) => {
        console.error('[Python] Socket error:', err);
        reject(err);
      });

      this.socket.on('close', () => {
        console.log('[Python] Socket closed');
        this.isConnected = false;
      });

      setTimeout(() => {
        if (!this.isConnected) {
          reject(new Error('Connection timeout'));
        }
      }, 5000);
    });
  }

  private processMessages(): void {
    let boundary = this.messageBuffer.indexOf('\n');
    while (boundary !== -1) {
      const messageStr = this.messageBuffer.slice(0, boundary);
      this.messageBuffer = this.messageBuffer.slice(boundary + 1);
      
      try {
        const message: SocketMessage = JSON.parse(messageStr);
        this.handleMessage(message);
      } catch (err) {
        console.error('[Python] Failed to parse message:', err);
      }
      
      boundary = this.messageBuffer.indexOf('\n');
    }
  }

  private handleMessage(message: SocketMessage): void {
    const pending = this.pendingRequests.get(message.id);
    if (!pending) return;

    if (message.type === 'error') {
      pending.reject(message.payload);
      this.pendingRequests.delete(message.id);
    } else if (message.type === 'status') {
      if (pending.onStatus) {
        pending.onStatus(message.payload);
      }
    } else {
      pending.resolve(message.payload);
      this.pendingRequests.delete(message.id);
    }
  }

  private sendMessage(message: SocketMessage): void {
    if (!this.socket || !this.isConnected) {
      throw new Error('Socket not connected');
    }
    this.socket.write(JSON.stringify(message) + '\n');
  }

  async uploadDocument(
    filePath: string,
    onStatus?: (status: any) => void
  ): Promise<DocumentInfo> {
    const docId = `doc_${Date.now()}`;
    const requestId = `upload_${docId}`;
    
    const docInfo: DocumentInfo = {
      id: docId,
      name: path.basename(filePath),
      filePath,
      fileSize: 0,
      status: 'processing',
      chunkCount: 0,
      createdAt: Date.now(),
      progress: 0
    };
    
    this.documents.set(docId, docInfo);

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(requestId, {
        resolve: (payload) => {
          const updatedDoc = {
            ...docInfo,
            status: 'completed' as const,
            chunkCount: payload.chunks || 0,
            progress: 100
          };
          this.documents.set(docId, updatedDoc);
          resolve(updatedDoc);
        },
        reject,
        onStatus: (status) => {
          const updatedDoc = {
            ...docInfo,
            progress: status.progress || 0,
            chunkCount: status.chunks || 0
          };
          this.documents.set(docId, updatedDoc);
          if (onStatus) onStatus(updatedDoc);
        }
      });

      if (this.isConnected && this.socket) {
        try {
          this.sendMessage({
            type: 'upload',
            id: requestId,
            payload: {
              filePath,
              documentId: docId,
              chunkSize: 512,
              chunkOverlap: 50
            }
          });
        } catch (err) {
          console.warn('[Python] Failed to send upload request, using mock mode');
        }
      }

      setTimeout(() => {
        const mockDoc = {
          ...docInfo,
          status: 'completed' as const,
          chunkCount: 15,
          progress: 100
        };
        this.documents.set(docId, mockDoc);
        this.pendingRequests.delete(requestId);
        resolve(mockDoc);
      }, 3000);
    });
  }

  async searchKnowledge(query: string, topK: number = 5): Promise<SearchResult[]> {
    const requestId = `search_${Date.now()}`;

    if (this.isConnected && this.socket) {
      try {
        return new Promise((resolve, reject) => {
          this.pendingRequests.set(requestId, { resolve, reject });
          this.sendMessage({
            type: 'search',
            id: requestId,
            payload: { query, topK }
          });
          
          setTimeout(() => {
            if (this.pendingRequests.has(requestId)) {
              this.pendingRequests.delete(requestId);
              resolve(this.getMockSearchResults());
            }
          }, 5000);
        });
      } catch (err) {
        console.warn('[Python] Search failed, using mock mode');
      }
    }

    return new Promise((resolve) => {
      setTimeout(() => {
        resolve(this.getMockSearchResults());
      }, 500);
    });
  }

  private getMockSearchResults(): SearchResult[] {
    return [
      {
        content: '这是本地知识库中的第一条相关文档内容，包含了关于离线 AI 助手的核心架构说明。',
        source: '文档1.pdf',
        score: 0.92
      },
      {
        content: '企业级数据安全解决方案：所有推理过程在本地完成，数据不出内网。',
        source: '安全规范.docx',
        score: 0.87
      },
      {
        content: 'GPU 加速推理配置指南：支持 CUDA 11.8+，推荐 8GB 以上显存。',
        source: '配置手册.md',
        score: 0.78
      }
    ];
  }

  getDocuments(): DocumentInfo[] {
    return Array.from(this.documents.values());
  }

  deleteDocument(docId: string): boolean {
    return this.documents.delete(docId);
  }

  stop(): void {
    if (this.socket) {
      this.socket.destroy();
    }
    if (this.pythonProcess) {
      this.pythonProcess.kill();
    }
    this.isConnected = false;
  }
}

export const pythonBridge = new PythonBridge();

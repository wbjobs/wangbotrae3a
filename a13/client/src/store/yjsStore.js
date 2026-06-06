import * as Y from 'yjs';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { IndexeddbPersistence } from 'y-indexeddb';
import { WebsocketProvider } from 'y-websocket';
import { v4 as uuidv4 } from 'uuid';

const WS_URL = 'ws://localhost:3002';
const CHUNK_SIZE = 512 * 1024;

const CHUNKED_MESSAGE_FLAG = 0x80;

const docs = new Map();
const providers = new Map();
const persistences = new Map();
const snippetIndexDoc = {
  doc: null,
  persistence: null,
  provider: null,
};

const messageQueue = new Map();

function encodeChunkedMessage(messageId, chunkIndex, totalChunks, payload, originalType) {
  const header = new Uint8Array(14);
  const view = new DataView(header.buffer);
  view.setUint8(0, CHUNKED_MESSAGE_FLAG);
  view.setUint8(1, originalType);
  view.setUint32(2, messageId, false);
  view.setUint32(6, chunkIndex, false);
  view.setUint32(10, totalChunks, false);
  
  const result = new Uint8Array(header.length + payload.length);
  result.set(header, 0);
  result.set(payload, header.length);
  return result;
}

function decodeChunkedMessage(uint8Message) {
  const view = new DataView(uint8Message.buffer);
  const flag = view.getUint8(0);
  if (flag !== CHUNKED_MESSAGE_FLAG) {
    return null;
  }
  return {
    originalType: view.getUint8(1),
    messageId: view.getUint32(2, false),
    chunkIndex: view.getUint32(6, false),
    totalChunks: view.getUint32(10, false),
    payload: uint8Message.slice(14),
  };
}

function splitMessage(message, originalType) {
  if (message.length <= CHUNK_SIZE) {
    return [message];
  }

  const messageId = Math.floor(Math.random() * 0xFFFFFFFF);
  const chunks = [];
  const totalChunks = Math.ceil(message.length / CHUNK_SIZE);

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, message.length);
    const payload = message.slice(start, end);
    chunks.push(encodeChunkedMessage(messageId, i, totalChunks, payload, originalType));
  }

  return chunks;
}

function setupChunkedMessaging(provider) {
  const receivedChunks = new Map();

  const originalSend = provider.ws?.send?.bind(provider.ws);
  if (originalSend) {
    provider.ws.send = function(data) {
      const uint8Data = new Uint8Array(data);
      const messageType = decoding.readVarUint(decoding.createDecoder(uint8Data));
      const chunks = splitMessage(uint8Data, messageType);
      chunks.forEach(chunk => {
        if (provider.ws?.readyState === WebSocket.OPEN) {
          originalSend.call(provider.ws, chunk);
        }
      });
    };
  }

  if (provider.ws) {
    const originalMessageHandler = provider.ws.onmessage;
    provider.ws.onmessage = async (event) => {
      const uint8Message = new Uint8Array(await event.data.arrayBuffer());
      const decoded = decodeChunkedMessage(uint8Message);

      if (!decoded) {
        if (originalMessageHandler) {
          const syntheticEvent = { ...event, data: uint8Message };
          originalMessageHandler.call(provider.ws, syntheticEvent);
        }
        return;
      }

      const { messageId, chunkIndex, totalChunks, payload, originalType } = decoded;

      if (!receivedChunks.has(messageId)) {
        receivedChunks.set(messageId, {
          chunks: new Array(totalChunks),
          receivedCount: 0,
          totalChunks,
          originalType,
        });
      }

      const msgState = receivedChunks.get(messageId);
      msgState.chunks[chunkIndex] = payload;
      msgState.receivedCount++;

      if (msgState.receivedCount === msgState.totalChunks) {
        const totalLength = msgState.chunks.reduce((sum, c) => sum + c.length, 0);
        const fullMessage = new Uint8Array(totalLength);
        let offset = 0;
        msgState.chunks.forEach(chunk => {
          fullMessage.set(chunk, offset);
          offset += chunk.length;
        });

        receivedChunks.delete(messageId);

        if (originalMessageHandler) {
          const syntheticEvent = { ...event, data: fullMessage };
          originalMessageHandler.call(provider.ws, syntheticEvent);
        }
      }
    };
  }
}

export async function getSnippetIndex() {
  if (snippetIndexDoc.doc) return snippetIndexDoc;

  const ydoc = new Y.Doc();
  snippetIndexDoc.doc = ydoc;

  const persistence = new IndexeddbPersistence('snippet-index', ydoc);
  snippetIndexDoc.persistence = persistence;

  await new Promise((resolve) => {
    persistence.on('synced', resolve);
  });

  const snippetsArray = ydoc.getArray('snippets');
  if (snippetsArray.length === 0) {
    ydoc.transact(() => {
      snippetsArray.insert(0, []);
    });
  }

  if (!snippetIndexDoc.provider) {
    const provider = new WebsocketProvider(
      WS_URL,
      '',
      ydoc,
      {
        params: { docId: 'snippet-index' },
        connect: true,
        maxBackoffTime: 5000,
      }
    );

    provider.on('status', (event) => {
      console.log(`Snippet index WebSocket status: ${event.status}`);
      if (event.status === 'connected') {
        setupChunkedMessaging(provider);
      }
    });

    snippetIndexDoc.provider = provider;
  }

  return snippetIndexDoc;
}

export async function markSnippetDeleted(docId, deleted = true) {
  const index = await getSnippetIndex();
  const snippetsArray = index.doc.getArray('snippets');
  const snippets = snippetsArray.get(0) || [];
  
  const idx = snippets.findIndex(s => s.docId === docId);
  if (idx !== -1) {
    const updated = [...snippets];
    updated[idx] = { ...updated[idx], deleted, deletedAt: Date.now() };
    snippetsArray.delete(0);
    snippetsArray.insert(0, [updated]);
  }

  if (docs.has(docId)) {
    const ydoc = docs.get(docId);
    const meta = ydoc.getMap('meta');
    meta.set('deleted', deleted);
    meta.set('deletedAt', Date.now());
  }
}

export function getOrCreateDoc(docId) {
  if (docs.has(docId)) {
    return docs.get(docId);
  }

  const ydoc = new Y.Doc();
  const meta = ydoc.getMap('meta');
  if (!meta.get('createdAt')) {
    meta.set('createdAt', Date.now());
  }
  
  docs.set(docId, ydoc);
  return ydoc;
}

export function setupIndexedDBPersistence(docId, ydoc) {
  if (persistences.has(docId)) {
    return persistences.get(docId);
  }

  const persistence = new IndexeddbPersistence(docId, ydoc);
  
  persistence.on('synced', () => {
    console.log(`IndexedDB synced for document: ${docId}`);
  });

  persistences.set(docId, persistence);
  return persistence;
}

export function setupWebSocketProvider(docId, ydoc, onStatusChange) {
  if (providers.has(docId)) {
    return providers.get(docId);
  }

  const provider = new WebsocketProvider(
    WS_URL,
    '',
    ydoc,
    {
      params: { docId },
      connect: true,
      maxBackoffTime: 5000,
    }
  );

  provider.on('status', (event) => {
    console.log(`WebSocket status: ${event.status}`);
    if (event.status === 'connected') {
      setupChunkedMessaging(provider);
    }
    if (onStatusChange) {
      onStatusChange(event.status);
    }
  });

  provider.on('connection-close', () => {
    console.log('WebSocket connection closed');
  });

  provider.on('connection-error', (error) => {
    console.error('WebSocket connection error:', error);
  });

  providers.set(docId, provider);
  return provider;
}

export function cleanupDoc(docId) {
  const provider = providers.get(docId);
  if (provider) {
    provider.destroy();
    providers.delete(docId);
  }

  const persistence = persistences.get(docId);
  if (persistence) {
    persistence.destroy();
    persistences.delete(docId);
  }

  docs.delete(docId);
}

export function generateDocId() {
  return uuidv4();
}

export async function getAllLocalSnippets() {
  const databases = await indexedDB.databases();
  const localDocIds = databases
    .filter(db => db.name && db.name.startsWith('y-'))
    .map(db => db.name.slice(2));

  let indexSnippets = [];
  try {
    const index = await getSnippetIndex();
    const snippetsArray = index.doc.getArray('snippets');
    indexSnippets = (snippetsArray.get(0) || []).filter(s => !s.deleted);
  } catch (e) {
    console.warn('Failed to load snippet index:', e);
  }

  const snippetsMap = new Map();
  
  indexSnippets.forEach(s => {
    snippetsMap.set(s.docId, { ...s, local: false });
  });

  for (const docId of localDocIds) {
    try {
      const dbName = `y-${docId}`;
      const existing = snippetsMap.get(docId);
      if (existing) {
        existing.local = true;
      } else {
        snippetsMap.set(docId, { docId, local: true, createdAt: Date.now() });
      }
    } catch (e) {
      console.warn(`Failed to check local doc ${docId}:`, e);
    }
  }

  return Array.from(snippetsMap.values()).filter(s => !s.deleted);
}

export async function getRemoteSnippets() {
  try {
    const response = await fetch('/api/snippets');
    if (!response.ok) {
      throw new Error('Failed to fetch remote snippets');
    }
    return await response.json();
  } catch (error) {
    console.error('Failed to fetch remote snippets:', error);
    return [];
  }
}

export function getAwareness(docId) {
  const provider = providers.get(docId);
  return provider?.awareness;
}

export async function deleteSnippet(docId) {
  await markSnippetDeleted(docId, true);
  
  const dbName = `y-${docId}`;
  try {
    indexedDB.deleteDatabase(dbName);
  } catch (e) {
    console.warn('Failed to delete IndexedDB:', e);
  }
}

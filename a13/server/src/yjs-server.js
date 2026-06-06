import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness.js';
import * as syncProtocol from 'y-protocols/sync.js';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { getDocument, saveDocument, getSnippetIndex, saveSnippetIndex, saveUpdate } from './db.js';

const messageSync = 0;
const messageAwareness = 1;
const messageQueryAwareness = 3;

const CHUNKED_MESSAGE_FLAG = 0x80;
const CHUNK_SIZE = 512 * 1024;

const docs = new Map();
const persistenceThrottle = 2000;
const saveTimeout = new Map();

let snippetIndexDoc = null;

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

async function loadSnippetIndex() {
  if (snippetIndexDoc) return snippetIndexDoc;

  snippetIndexDoc = new Y.Doc();
  const stored = await getSnippetIndex();
  if (stored && stored.stateVector) {
    try {
      const stateVector = Buffer.from(stored.stateVector.buffer);
      Y.applyUpdate(snippetIndexDoc, stateVector);
    } catch (e) {
      console.error('Failed to load snippet index:', e);
    }
  }

  snippetIndexDoc.on('update', () => {
    throttleSaveIndex();
  });

  return snippetIndexDoc;
}

const indexSaveTimeout = { current: null };
function throttleSaveIndex() {
  if (indexSaveTimeout.current) {
    clearTimeout(indexSaveTimeout.current);
  }
  indexSaveTimeout.current = setTimeout(async () => {
    try {
      const stateVector = Y.encodeStateAsUpdate(snippetIndexDoc);
      await saveSnippetIndex(stateVector);
    } catch (e) {
      console.error('Failed to save snippet index:', e);
    }
  }, persistenceThrottle);
}

async function loadDocument(docId) {
  if (docs.has(docId)) {
    return docs.get(docId);
  }

  const ydoc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(ydoc);

  const meta = ydoc.getMap('meta');
  if (!meta.get('createdAt')) {
    meta.set('createdAt', Date.now());
  }

  const storedDoc = await getDocument(docId);
  if (storedDoc && storedDoc.stateVector) {
    try {
      const stateVector = Buffer.from(storedDoc.stateVector.buffer);
      Y.applyUpdate(ydoc, stateVector, 'load');
    } catch (e) {
      console.error('Failed to load document:', e);
    }
  }

  docs.set(docId, { ydoc, awareness });

  ydoc.on('update', (update, origin) => {
    throttleSave(docId, ydoc);
    if (origin !== 'load') {
      saveUpdate(docId, update, origin?.clientId || 'server').catch(e => {
        console.error('Failed to save update:', e);
      });
    }
  });

  const indexDoc = await loadSnippetIndex();
  const snippetsArray = indexDoc.getArray('snippets');
  const existing = snippetsArray.toArray().find(s => s.docId === docId);
  if (!existing) {
    snippetsArray.push([{ docId, createdAt: meta.get('createdAt'), deleted: false }]);
  }

  return { ydoc, awareness };
}

function throttleSave(docId, ydoc) {
  if (saveTimeout.has(docId)) {
    clearTimeout(saveTimeout.get(docId));
  }

  saveTimeout.set(
    docId,
    setTimeout(async () => {
      try {
        const stateVector = Y.encodeStateAsUpdate(ydoc);
        const content = ydoc.getText('content').toString();
        const meta = ydoc.getMap('meta');
        const deleted = meta.get('deleted') === true;
        await saveDocument(docId, stateVector, content, deleted);
      } catch (e) {
        console.error('Failed to save document:', e);
      }
    }, persistenceThrottle)
  );
}

export async function handleConnection(ws, req) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const docId = url.searchParams.get('docId');

  if (!docId) {
    ws.close(1008, 'docId required');
    return;
  }

  const { ydoc, awareness } = await loadDocument(docId);

  const receivedChunks = new Map();

  const send = (message) => {
    if (ws.readyState !== ws.OPEN) return;
    
    const uint8Message = new Uint8Array(message);
    const firstByte = uint8Message[0];
    const isSyncMessage = firstByte === 0 || firstByte === 1 || firstByte === 2;
    const messageType = isSyncMessage ? 0 : firstByte;
    
    const chunks = splitMessage(uint8Message, messageType);
    chunks.forEach(chunk => {
      if (ws.readyState === ws.OPEN) {
        ws.send(chunk);
      }
    });
  };

  const processMessage = (uint8Message) => {
    try {
      const encoder = encoding.createEncoder();
      const decoder = decoding.createDecoder(uint8Message);
      const messageType = decoding.readVarUint(decoder);

      if (messageHandlers[messageType]) {
        messageHandlers[messageType](encoder, decoder, null, ws);
      }
    } catch (e) {
      console.error('Message handling error:', e);
    }
  };

  const syncMessageHandler = (encoder, decoder, _tr, origin) => {
    syncProtocol.readSyncMessage(decoder, encoder, ydoc, origin);
    if (encoder.length > 1) {
      send(encoder.toUint8Array());
    }
  };

  const messageHandlers = {
    [messageSync]: (encoder, decoder, _tr, origin) => {
      syncMessageHandler(encoder, decoder, _tr, origin);
    },
    [messageAwareness]: (encoder, decoder, _tr, origin) => {
      awarenessProtocol.applyAwarenessUpdate(
        awareness,
        decoder,
        origin
      );
    },
    [messageQueryAwareness]: (encoder, decoder, _tr, origin) => {
      const states = awarenessProtocol.getAwarenessStates(awareness, decoder, origin);
      const encoder2 = encoding.createEncoder();
      encoding.writeVarUint(encoder2, messageAwareness);
      awarenessProtocol.encodeAwarenessStates(awareness, Array.from(states.keys()), encoder2);
      send(encoder2.toUint8Array());
    },
  };

  ws.on('message', async (message) => {
    try {
      const uint8Message = new Uint8Array(message);
      const decoded = decodeChunkedMessage(uint8Message);

      if (!decoded) {
        processMessage(uint8Message);
        return;
      }

      const { messageId, chunkIndex, totalChunks, payload } = decoded;

      if (!receivedChunks.has(messageId)) {
        receivedChunks.set(messageId, {
          chunks: new Array(totalChunks),
          receivedCount: 0,
          totalChunks,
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
        processMessage(fullMessage);
      }
    } catch (e) {
      console.error('Message handling error:', e);
    }
  });

  const awarenessChangeHandler = ({ added, updated, removed }, _origin) => {
    const changedClients = added.concat(updated, removed);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, messageAwareness);
    awarenessProtocol.encodeAwarenessStates(awareness, changedClients, encoder);
    send(encoder.toUint8Array());
  };

  awareness.on('change', awarenessChangeHandler);

  const ydocUpdateHandler = (update, _origin) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, messageSync);
    syncProtocol.writeUpdate(encoder, update);
    send(encoder.toUint8Array());
  };

  ydoc.on('update', ydocUpdateHandler);

  const syncEncoder = encoding.createEncoder();
  encoding.writeVarUint(syncEncoder, messageSync);
  syncProtocol.writeSyncStep1(syncEncoder, ydoc);
  send(syncEncoder.toUint8Array());

  const awarenessEncoder = encoding.createEncoder();
  encoding.writeVarUint(awarenessEncoder, messageAwareness);
  awarenessProtocol.encodeAwarenessStates(
    awareness,
    Array.from(awareness.getStates().keys()),
    awarenessEncoder
  );
  send(awarenessEncoder.toUint8Array());

  ws.on('close', () => {
    awareness.off('change', awarenessChangeHandler);
    ydoc.off('update', ydocUpdateHandler);
    receivedChunks.clear();
  });
}

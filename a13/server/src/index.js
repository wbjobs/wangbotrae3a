import 'dotenv/config';
import express from 'express';
import { WebSocketServer } from 'ws';
import cors from 'cors';
import http from 'http';
import * as Y from 'yjs';
import { connectDB, getAllSnippets, getUpdates, getUpdateTimeline, getDocument } from './db.js';
import { handleConnection } from './yjs-server.js';

const PORT = process.env.PORT || 3001;
const WS_PORT = process.env.WS_PORT || 3002;
const MONGODB_URI = process.env.MONGODB_URI;

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);

app.get('/api/snippets', async (req, res) => {
  try {
    const snippets = await getAllSnippets();
    res.json(snippets);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snippets/:docId/timeline', async (req, res) => {
  try {
    const { docId } = req.params;
    const timeline = await getUpdateTimeline(docId);
    res.json(timeline.map(t => ({
      _id: t._id.toString(),
      timestamp: t.timestamp,
      clientId: t.clientId,
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snippets/:docId/version', async (req, res) => {
  try {
    const { docId } = req.params;
    const { at } = req.query;
    
    if (!at) {
      return res.status(400).json({ error: 'Missing "at" query parameter (ISO timestamp)' });
    }

    const targetTime = new Date(at);
    const updates = await getUpdates(docId, null, targetTime);

    const tempDoc = new Y.Doc();
    
    const storedDoc = await getDocument(docId);
    if (storedDoc && storedDoc.stateVector) {
      try {
        const initialState = Buffer.from(storedDoc.stateVector.buffer);
        Y.applyUpdate(tempDoc, initialState, 'load');
      } catch (e) {
        console.error('Failed to apply initial state:', e);
      }
    }

    const earliestUpdate = updates.length > 0 ? updates[0].timestamp : null;
    if (earliestUpdate && storedDoc) {
      const docCreatedAt = storedDoc.createdAt;
      if (new Date(docCreatedAt) <= earliestUpdate) {
        const tempDoc2 = new Y.Doc();
        for (const u of updates) {
          try {
            const updateData = Buffer.from(u.update.buffer);
            Y.applyUpdate(tempDoc2, updateData, 'load');
          } catch (e) {
            console.error('Failed to apply update:', e);
          }
        }
        const content = tempDoc2.getText('content').toString();
        return res.json({ content, timestamp: targetTime, updateCount: updates.length });
      }
    }

    for (const u of updates) {
      try {
        const updateData = Buffer.from(u.update.buffer);
        Y.applyUpdate(tempDoc, updateData, 'load');
      } catch (e) {
        console.error('Failed to apply update:', e);
      }
    }

    const content = tempDoc.getText('content').toString();
    res.json({ content, timestamp: targetTime, updateCount: updates.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snippets/:docId/updates', async (req, res) => {
  try {
    const { docId } = req.params;
    const { from, to } = req.query;
    const updates = await getUpdates(docId, from, to);
    res.json(updates.map(u => ({
      _id: u._id.toString(),
      timestamp: u.timestamp,
      clientId: u.clientId,
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const wss = new WebSocketServer({ port: WS_PORT });

wss.on('connection', handleConnection);

async function start() {
  try {
    await connectDB(MONGODB_URI);
    
    server.listen(PORT, () => {
      console.log(`HTTP server running on port ${PORT}`);
      console.log(`WebSocket server running on port ${WS_PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

start();

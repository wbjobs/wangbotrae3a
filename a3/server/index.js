const express = require('express');
const Database = require('better-sqlite3');
const zlib = require('zlib');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SNAPSHOT_INTERVAL = 100;

app.use(express.raw({ type: 'application/octet-stream', limit: '10mb' }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'frontend', 'dist')));

const db = new Database(path.join(__dirname, 'data.db'));

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS documents (
    doc_id TEXT PRIMARY KEY,
    binary_state BLOB NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id TEXT NOT NULL,
    binary_update BLOB NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    FOREIGN KEY (doc_id) REFERENCES documents(doc_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id TEXT NOT NULL,
    binary_snapshot BLOB NOT NULL,
    last_update_id INTEGER NOT NULL,
    is_compressed INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    FOREIGN KEY (doc_id) REFERENCES documents(doc_id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_updates_doc_id ON updates(doc_id);
  CREATE INDEX IF NOT EXISTS idx_updates_created_at ON updates(created_at);
  CREATE INDEX IF NOT EXISTS idx_snapshots_doc_id ON snapshots(doc_id);
  CREATE INDEX IF NOT EXISTS idx_snapshots_last_update_id ON snapshots(last_update_id);
`);

function compress(data) {
  return zlib.gzipSync(data);
}

function decompress(data) {
  return zlib.gunzipSync(data);
}

function getLatestSnapshot(docId) {
  return db.prepare(
    'SELECT id, last_update_id, is_compressed, created_at, length(binary_snapshot) as size FROM snapshots WHERE doc_id = ? ORDER BY last_update_id DESC LIMIT 1'
  ).get(docId);
}

function getSnapshotWithData(docId) {
  return db.prepare(
    'SELECT id, last_update_id, is_compressed, binary_snapshot, created_at FROM snapshots WHERE doc_id = ? ORDER BY last_update_id DESC LIMIT 1'
  ).get(docId);
}

function createSnapshotIfNeeded(docId, currentUpdateId) {
  const latestSnapshot = getLatestSnapshot(docId);
  const lastSnapshotUpdateId = latestSnapshot ? latestSnapshot.last_update_id : 0;
  const updatesSinceSnapshot = currentUpdateId - lastSnapshotUpdateId;

  if (updatesSinceSnapshot >= SNAPSHOT_INTERVAL) {
    const docRow = db.prepare('SELECT binary_state FROM documents WHERE doc_id = ?').get(docId);
    if (docRow) {
      const compressed = compress(docRow.binary_state);
      db.prepare(
        'INSERT INTO snapshots (doc_id, binary_snapshot, last_update_id, is_compressed) VALUES (?, ?, ?, 1)'
      ).run(docId, compressed, currentUpdateId);

      const oldSnapshots = db.prepare(
        'SELECT id FROM snapshots WHERE doc_id = ? ORDER BY last_update_id DESC LIMIT -1 OFFSET 3'
      ).all(docId);
      if (oldSnapshots.length > 0) {
        const ids = oldSnapshots.map(s => s.id).join(',');
        db.prepare(`DELETE FROM snapshots WHERE id IN (${ids})`).run();
      }

      db.prepare(
        'DELETE FROM updates WHERE doc_id = ? AND id <= ?'
      ).run(docId, currentUpdateId);
    }
  }
}

app.post('/sync/:docId', (req, res) => {
  const docId = req.params.docId;

  if (!docId || typeof docId !== 'string' || docId.length > 256) {
    return res.status(400).json({ error: 'Invalid doc_id' });
  }

  const contentType = req.get('Content-Type') || '';

  if (contentType.includes('application/octet-stream') && Buffer.isBuffer(req.body) && req.body.length > 0) {
    return handleIncrementalSync(docId, req.body, res);
  }

  if (contentType.includes('application/json') && req.body && req.body.action === 'create') {
    return handleCreateDocument(docId, res);
  }

  return res.status(400).json({ error: 'Invalid request. Send binary update as application/octet-stream or JSON with action.' });
});

function handleCreateDocument(docId, res) {
  const existing = db.prepare('SELECT doc_id FROM documents WHERE doc_id = ?').get(docId);
  if (existing) {
    const row = db.prepare('SELECT binary_state FROM documents WHERE doc_id = ?').get(docId);
    const snapshot = getLatestSnapshot(docId);
    return res.status(200).json({
      doc_id: docId,
      status: 'exists',
      state_length: row.binary_state.length,
      snapshot: snapshot || null
    });
  }

  const Y = require('yjs');
  const doc = new Y.Doc();
  const state = Y.encodeStateAsUpdate(doc);
  const stateBuffer = Buffer.from(state);

  db.prepare(
    'INSERT INTO documents (doc_id, binary_state) VALUES (?, ?)'
  ).run(docId, stateBuffer);

  return res.status(201).json({
    doc_id: docId,
    status: 'created',
    state_length: stateBuffer.length,
    snapshot: null
  });
}

function handleIncrementalSync(docId, updateBuffer, res) {
  const Y = require('yjs');

  const existing = db.prepare('SELECT binary_state FROM documents WHERE doc_id = ?').get(docId);
  if (!existing) {
    return res.status(404).json({ error: 'Document not found. Create it first with action=create.' });
  }

  try {
    const serverDoc = new Y.Doc();
    const serverSvBefore = Y.encodeStateVector(serverDoc);
    Y.applyUpdate(serverDoc, new Uint8Array(existing.binary_state));

    const clientDoc = new Y.Doc();
    Y.applyUpdate(clientDoc, new Uint8Array(existing.binary_state));

    const svBefore = Y.encodeStateVector(clientDoc);
    Y.applyUpdate(clientDoc, new Uint8Array(updateBuffer));
    const svAfter = Y.encodeStateVector(clientDoc);

    const incrementalUpdate = Y.encodeStateAsUpdate(clientDoc, svBefore);

    if (incrementalUpdate.length > 2) {
      const insertResult = db.prepare(
        'INSERT INTO updates (doc_id, binary_update) VALUES (?, ?)'
      ).run(docId, Buffer.from(incrementalUpdate));
      const newUpdateId = insertResult.lastInsertRowid;

      Y.applyUpdate(serverDoc, incrementalUpdate);
      const mergedState = Y.encodeStateAsUpdate(serverDoc);
      const mergedBuffer = Buffer.from(mergedState);

      db.prepare(
        `UPDATE documents SET binary_state = ?, updated_at = strftime('%s','now') WHERE doc_id = ?`
      ).run(mergedBuffer, docId);

      createSnapshotIfNeeded(docId, newUpdateId);

      const snapshot = getLatestSnapshot(docId);

      return res.status(200).json({
        doc_id: docId,
        status: 'merged',
        received_bytes: updateBuffer.length,
        state_length: mergedBuffer.length,
        snapshot: snapshot || null,
        new_update_id: newUpdateId
      });
    } else {
      return res.status(200).json({
        doc_id: docId,
        status: 'no_change',
        received_bytes: updateBuffer.length,
        state_length: existing.binary_state.length
      });
    }
  } catch (err) {
    return res.status(400).json({ error: 'Failed to apply update: ' + err.message });
  }
}

app.get('/sync/:docId', (req, res) => {
  const docId = req.params.docId;
  const afterUpdateId = parseInt(req.query.after, 10) || 0;

  const doc = db.prepare('SELECT binary_state, updated_at FROM documents WHERE doc_id = ?').get(docId);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found' });
  }

  const pendingUpdates = db.prepare(
    'SELECT id, binary_update, created_at FROM updates WHERE doc_id = ? AND id > ? ORDER BY id ASC'
  ).all(docId, afterUpdateId);

  const stateBuffer = doc.binary_state;
  const snapshot = getLatestSnapshot(docId);

  if (req.headers.accept === 'application/octet-stream') {
    res.set('Content-Type', 'application/octet-stream');
    res.set('X-Doc-Id', docId);
    res.set('X-State-Length', stateBuffer.length.toString());
    res.set('X-Updated-At', doc.updated_at.toString());
    if (snapshot) {
      res.set('X-Snapshot-Id', snapshot.id.toString());
      res.set('X-Snapshot-Update-Id', snapshot.last_update_id.toString());
    }
    return res.send(stateBuffer);
  }

  return res.status(200).json({
    doc_id: docId,
    state_length: stateBuffer.length,
    updated_at: doc.updated_at,
    snapshot: snapshot || null,
    pending_updates: pendingUpdates.map(u => ({
      id: u.id,
      size: u.binary_update.length,
      created_at: u.created_at
    }))
  });
});

app.get('/sync/:docId/updates', (req, res) => {
  const docId = req.params.docId;
  const afterUpdateId = parseInt(req.query.after, 10) || 0;

  const updates = db.prepare(
    'SELECT id, binary_update FROM updates WHERE doc_id = ? AND id > ? ORDER BY id ASC'
  ).all(docId, afterUpdateId);

  if (updates.length === 0) {
    return res.status(200).json({ doc_id: docId, updates: [], last_update_id: afterUpdateId });
  }

  const totalSize = updates.reduce((sum, u) => sum + u.binary_update.length, 0);
  const combined = Buffer.concat(updates.map(u => u.binary_update));
  const lastId = updates[updates.length - 1].id;

  res.set('Content-Type', 'application/octet-stream');
  res.set('X-Doc-Id', docId);
  res.set('X-Last-Update-Id', lastId.toString());
  res.set('X-Update-Count', updates.length.toString());
  res.set('X-Total-Size', totalSize.toString());
  return res.send(combined);
});

app.get('/sync/:docId/state-vector', (req, res) => {
  const docId = req.params.docId;

  const doc = db.prepare('SELECT binary_state FROM documents WHERE doc_id = ?').get(docId);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found' });
  }

  const Y = require('yjs');
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, new Uint8Array(doc.binary_state));
  const sv = Y.encodeStateVector(ydoc);
  const svBuffer = Buffer.from(sv);

  res.set('Content-Type', 'application/octet-stream');
  return res.send(svBuffer);
});

app.get('/sync/:docId/snapshot', (req, res) => {
  const docId = req.params.docId;

  const snapshot = getSnapshotWithData(docId);
  if (!snapshot) {
    return res.status(404).json({ error: 'No snapshot available' });
  }

  const data = snapshot.is_compressed ? decompress(snapshot.binary_snapshot) : snapshot.binary_snapshot;

  res.set('Content-Type', 'application/octet-stream');
  res.set('X-Doc-Id', docId);
  res.set('X-Snapshot-Id', snapshot.id.toString());
  res.set('X-Last-Update-Id', snapshot.last_update_id.toString());
  res.set('X-Created-At', snapshot.created_at.toString());
  res.set('X-Is-Compressed', snapshot.is_compressed ? 'true' : 'false');
  res.set('X-Original-Size', data.length.toString());
  res.set('X-Compressed-Size', snapshot.binary_snapshot.length.toString());

  return res.send(Buffer.from(data));
});

app.get('/sync/:docId/snapshot-info', (req, res) => {
  const docId = req.params.docId;
  const snapshot = getLatestSnapshot(docId);

  if (!snapshot) {
    return res.status(404).json({ error: 'No snapshot available' });
  }

  return res.status(200).json(snapshot);
});

app.post('/sync/:docId/diff', (req, res) => {
  const docId = req.params.docId;

  const doc = db.prepare('SELECT binary_state FROM documents WHERE doc_id = ?').get(docId);
  if (!doc) {
    return res.status(404).json({ error: 'Document not found' });
  }

  const Y = require('yjs');
  const serverDoc = new Y.Doc();
  Y.applyUpdate(serverDoc, new Uint8Array(doc.binary_state));

  const snapshot = getLatestSnapshot(docId);

  const contentType = req.get('Content-Type') || '';
  const hasClientSv = contentType.includes('application/octet-stream') && Buffer.isBuffer(req.body) && req.body.length > 0;

  const clientSv = hasClientSv ? new Uint8Array(req.body) : new Uint8Array();
  const diff = Y.encodeStateAsUpdate(serverDoc, clientSv);
  const diffBuffer = Buffer.from(diff);
  const hasDiff = diffBuffer.length > 2;

  const useSnapshot = snapshot && snapshot.id;
  const willUseSnapshot = !hasClientSv && useSnapshot;

  res.set('Content-Type', 'application/octet-stream');
  res.set('X-Doc-Id', docId);
  res.set('X-Has-Diff', hasDiff ? 'true' : 'false');
  res.set('X-Diff-Type', willUseSnapshot ? 'snapshot' : (hasClientSv ? 'incremental' : 'full'));

  if (snapshot) {
    res.set('X-Snapshot-Id', snapshot.id.toString());
    res.set('X-Snapshot-Update-Id', snapshot.last_update_id.toString());
    res.set('X-Snapshot-Size', snapshot.size.toString());
  }

  if (willUseSnapshot) {
    const snapshotData = getSnapshotWithData(docId);
    const decompressed = decompress(snapshotData.binary_snapshot);
    const snapshotSv = Y.encodeStateVector(serverDoc);

    const combined = Buffer.concat([
      Buffer.from([0x01]),
      Buffer.from([snapshot.last_update_id >> 24 & 0xFF, snapshot.last_update_id >> 16 & 0xFF, snapshot.last_update_id >> 8 & 0xFF, snapshot.last_update_id & 0xFF]),
      Buffer.from([snapshotSv.length >> 24 & 0xFF, snapshotSv.length >> 16 & 0xFF, snapshotSv.length >> 8 & 0xFF, snapshotSv.length & 0xFF]),
      Buffer.from(snapshotSv),
      decompressed
    ]);

    return res.send(combined);
  }

  return res.send(diffBuffer);
});

app.post('/sync/:docId/snapshot-and-updates', (req, res) => {
  const docId = req.params.docId;

  const docRow = db.prepare('SELECT binary_state FROM documents WHERE doc_id = ?').get(docId);
  if (!docRow) {
    return res.status(404).json({ error: 'Document not found' });
  }

  const snapshot = getSnapshotWithData(docId);

  if (!snapshot) {
    res.set('Content-Type', 'application/octet-stream');
    res.set('X-Doc-Id', docId);
    res.set('X-Has-Snapshot', 'false');
    res.set('X-Last-Update-Id', '0');
    return res.send(docRow.binary_state);
  }

  const Y = require('yjs');

  const decompressed = decompress(snapshot.binary_snapshot);
  const afterUpdateId = snapshot.last_update_id;

  const snapshotDoc = new Y.Doc();
  Y.applyUpdate(snapshotDoc, new Uint8Array(decompressed));
  const snapshotSv = Y.encodeStateVector(snapshotDoc);

  const serverDoc = new Y.Doc();
  Y.applyUpdate(serverDoc, new Uint8Array(docRow.binary_state));

  const incrementalDiff = Y.encodeStateAsUpdate(serverDoc, snapshotSv);

  let actualIncremental = Buffer.alloc(0);
  let actualCount = 0;

  if (incrementalDiff.length > 2) {
    actualIncremental = Buffer.from(incrementalDiff);
    actualCount = 1;
  }

  const lastUpdateInfo = db.prepare(
    'SELECT id FROM updates WHERE doc_id = ? ORDER BY id DESC LIMIT 1'
  ).get(docId);
  const lastUpdateId = lastUpdateInfo ? lastUpdateInfo.id : afterUpdateId;

  const response = Buffer.concat([
    Buffer.from([0x01]),
    Buffer.from([afterUpdateId >> 24 & 0xFF, afterUpdateId >> 16 & 0xFF, afterUpdateId >> 8 & 0xFF, afterUpdateId & 0xFF]),
    Buffer.from([decompressed.length >> 24 & 0xFF, decompressed.length >> 16 & 0xFF, decompressed.length >> 8 & 0xFF, decompressed.length & 0xFF]),
    decompressed,
    Buffer.from([actualCount >> 24 & 0xFF, actualCount >> 16 & 0xFF, actualCount >> 8 & 0xFF, actualCount & 0xFF]),
    Buffer.from([actualIncremental.length >> 24 & 0xFF, actualIncremental.length >> 16 & 0xFF, actualIncremental.length >> 8 & 0xFF, actualIncremental.length & 0xFF]),
    actualIncremental
  ]);

  res.set('Content-Type', 'application/octet-stream');
  res.set('X-Doc-Id', docId);
  res.set('X-Has-Snapshot', 'true');
  res.set('X-Snapshot-Update-Id', afterUpdateId.toString());
  res.set('X-Last-Update-Id', lastUpdateId.toString());
  res.set('X-Snapshot-Size', decompressed.length.toString());
  res.set('X-Incremental-Count', actualCount.toString());
  res.set('X-Incremental-Size', actualIncremental.length.toString());

  snapshotDoc.destroy();
  serverDoc.destroy();

  return res.send(response);
});

app.get('/documents', (req, res) => {
  const docs = db.prepare(`
    SELECT d.doc_id, d.created_at, d.updated_at, 
           length(d.binary_state) as state_size,
           (SELECT MAX(last_update_id) FROM snapshots s WHERE s.doc_id = d.doc_id) as last_snapshot_id,
           (SELECT COUNT(*) FROM updates u WHERE u.doc_id = d.doc_id) as update_count
    FROM documents d
    ORDER BY d.updated_at DESC
  `).all();
  return res.status(200).json(docs);
});

app.delete('/sync/:docId', (req, res) => {
  const docId = req.params.docId;

  db.prepare('DELETE FROM snapshots WHERE doc_id = ?').run(docId);
  db.prepare('DELETE FROM updates WHERE doc_id = ?').run(docId);
  const result = db.prepare('DELETE FROM documents WHERE doc_id = ?').run(docId);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Document not found' });
  }

  return res.status(200).json({ doc_id: docId, status: 'deleted' });
});

app.get('/health', (req, res) => {
  return res.status(200).json({ status: 'ok', timestamp: Date.now() });
});

app.get('*', (req, res) => {
  const indexPath = path.join(__dirname, '..', 'frontend', 'dist', 'index.html');
  res.sendFile(indexPath, (err) => {
    if (err) {
      res.status(200).json({ name: 'CRDT Todo API', version: '1.0.0' });
    }
  });
});

app.listen(PORT, () => {
  console.log(`CRDT Todo server running on http://localhost:${PORT}`);
  console.log(`Snapshot interval: every ${SNAPSHOT_INTERVAL} updates`);
  console.log(`API endpoints:`);
  console.log(`  POST   /sync/:docId                    - Push CRDT update (binary) or create doc (JSON)`);
  console.log(`  GET    /sync/:docId                    - Get document state`);
  console.log(`  GET    /sync/:docId/updates            - Get incremental updates`);
  console.log(`  GET    /sync/:docId/state-vector       - Get state vector`);
  console.log(`  GET    /sync/:docId/snapshot           - Get latest snapshot (decompressed)`);
  console.log(`  GET    /sync/:docId/snapshot-info      - Get snapshot metadata only`);
  console.log(`  POST   /sync/:docId/diff               - Get diff based on state vector`);
  console.log(`  POST   /sync/:docId/snapshot-and-updates - Get snapshot + incremental updates`);
  console.log(`  DELETE /sync/:docId                    - Delete document`);
  console.log(`  GET    /documents                      - List all documents`);
  console.log(`  GET    /health                         - Health check`);
});

process.on('SIGINT', () => {
  db.close();
  process.exit(0);
});

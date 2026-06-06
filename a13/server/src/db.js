import { MongoClient, Binary } from 'mongodb';

let client;
let db;

export async function connectDB(uri) {
  client = new MongoClient(uri);
  await client.connect();
  db = client.db();
  console.log('Connected to MongoDB');
  return db;
}

export function getDB() {
  return db;
}

export async function closeDB() {
  if (client) {
    await client.close();
  }
}

export async function getDocument(docId) {
  const collection = db.collection('documents');
  const doc = await collection.findOne({ docId });
  return doc;
}

export async function saveDocument(docId, stateVector, content, deleted = false) {
  const collection = db.collection('documents');
  await collection.updateOne(
    { docId },
    {
      $set: {
        stateVector: Binary.createFromBase64(Buffer.from(stateVector).toString('base64')),
        content,
        deleted,
        updatedAt: new Date(),
      },
      $setOnInsert: {
        docId,
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );
}

export async function getAllSnippets() {
  const collection = db.collection('documents');
  const snippets = await collection
    .find({ $or: [{ deleted: { $exists: false } }, { deleted: false }] })
    .project({ docId: 1, createdAt: 1, updatedAt: 1 })
    .sort({ updatedAt: -1 })
    .toArray();
  return snippets;
}

export async function getSnippetIndex() {
  const collection = db.collection('snippet_index');
  return await collection.findOne({ id: 'index' });
}

export async function saveSnippetIndex(stateVector) {
  const collection = db.collection('snippet_index');
  await collection.updateOne(
    { id: 'index' },
    {
      $set: {
        stateVector: Binary.createFromBase64(Buffer.from(stateVector).toString('base64')),
        updatedAt: new Date(),
      },
      $setOnInsert: {
        id: 'index',
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );
}

export async function saveUpdate(docId, update, clientId) {
  const collection = db.collection('updates');
  await collection.insertOne({
    docId,
    update: Binary.createFromBase64(Buffer.from(update).toString('base64')),
    clientId: clientId || 'unknown',
    timestamp: new Date(),
  });
}

export async function getUpdates(docId, from, to) {
  const collection = db.collection('updates');
  const query = { docId };
  if (from || to) {
    query.timestamp = {};
    if (from) query.timestamp.$gte = new Date(from);
    if (to) query.timestamp.$lte = new Date(to);
  }
  return await collection
    .find(query)
    .sort({ timestamp: 1 })
    .toArray();
}

export async function getUpdateTimeline(docId) {
  const collection = db.collection('updates');
  return await collection
    .find({ docId })
    .project({ timestamp: 1, clientId: 1 })
    .sort({ timestamp: 1 })
    .toArray();
}

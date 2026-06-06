const Y = require('yjs');

async function testSnapshot() {
  console.log('========================================');
  console.log('TEST: Snapshot Generation & Compression');
  console.log('========================================');
  console.log('');

  await fetch('http://localhost:3000/sync/snapshot-test2', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create' })
  });

  const doc = new Y.Doc();
  const todos = doc.getArray('todos');

  let pendingUpdates = [];
  doc.on('update', (update, origin) => {
    if (origin !== 'remote') {
      pendingUpdates.push(Buffer.from(update));
    }
  });

  const baseTodo = new Y.Map();
  baseTodo.set('id', 'base-task');
  const baseText = new Y.Text();
  baseText.insert(0, 'Initial task');
  baseTodo.set('text', baseText);
  baseTodo.set('completed', false);
  baseTodo.set('createdAt', Date.now());
  baseTodo.set('updatedAt', Date.now());
  todos.push([baseTodo]);

  for (const update of pendingUpdates) {
    await fetch('http://localhost:3000/sync/snapshot-test2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: update
    });
  }
  pendingUpdates = [];

  console.log('1. Initial state pushed');

  const NUM_UPDATES = 120;
  console.log(`2. Pushing ${NUM_UPDATES} updates to trigger snapshot generation...`);

  for (let i = 0; i < NUM_UPDATES; i++) {
    const newTodo = new Y.Map();
    newTodo.set('id', `task-${i}`);
    const newText = new Y.Text();
    newText.insert(0, `Task ${i}`);
    newTodo.set('text', newText);
    newTodo.set('completed', false);
    newTodo.set('createdAt', Date.now());
    newTodo.set('updatedAt', Date.now());
    todos.push([newTodo]);

    for (const update of pendingUpdates) {
      await fetch('http://localhost:3000/sync/snapshot-test2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: update
      });
    }
    pendingUpdates = [];

    if ((i + 1) % 30 === 0) {
      console.log(`   ... ${i + 1} updates pushed`);
    }
  }

  const docInfoRes = await fetch('http://localhost:3000/sync/snapshot-test2');
  const docInfo = await docInfoRes.json();
  console.log('');
  console.log('3. Document info after updates:');
  console.log('   state_size:', docInfo.state_length, 'bytes');
  console.log('   pending_updates:', docInfo.pending_updates.length);

  if (docInfo.snapshot) {
    console.log('   SNAPSHOT GENERATED!');
    console.log('   snapshot_id:', docInfo.snapshot.id);
    console.log('   snapshot_last_update_id:', docInfo.snapshot.last_update_id);
    console.log('   snapshot_compressed_size:', docInfo.snapshot.size, 'bytes');
  } else {
    console.log('   NO snapshot yet');
  }

  console.log('');
  console.log('4. Testing snapshot-and-updates endpoint...');
  const snapshotRes = await fetch('http://localhost:3000/sync/snapshot-test2/snapshot-and-updates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: Buffer.from([0])
  });

  console.log('   X-Has-Snapshot:', snapshotRes.headers.get('X-Has-Snapshot'));
  console.log('   X-Snapshot-Update-Id:', snapshotRes.headers.get('X-Snapshot-Update-Id'));
  console.log('   X-Last-Update-Id:', snapshotRes.headers.get('X-Last-Update-Id'));
  console.log('   X-Snapshot-Size:', snapshotRes.headers.get('X-Snapshot-Size'), 'bytes');
  console.log('   X-Incremental-Count:', snapshotRes.headers.get('X-Incremental-Count'));
  console.log('   X-Incremental-Size:', snapshotRes.headers.get('X-Incremental-Size'), 'bytes');

  const rawBuffer = new Uint8Array(await snapshotRes.arrayBuffer());
  console.log('   Response total size:', rawBuffer.length, 'bytes');

  function readUint32(buffer, offset) {
    return (buffer[offset] << 24) | (buffer[offset + 1] << 16) | (buffer[offset + 2] << 8) | buffer[offset + 3];
  }

  let offset = 0;
  const hasSnapshot = rawBuffer[offset] === 0x01;
  offset += 1;

  if (hasSnapshot) {
    const snapshotUpdateId = readUint32(rawBuffer, offset);
    offset += 4;
    const snapshotLen = readUint32(rawBuffer, offset);
    offset += 4;
    const snapshotData = rawBuffer.slice(offset, offset + snapshotLen);
    offset += snapshotLen;
    const updatesCount = readUint32(rawBuffer, offset);
    offset += 4;
    const updatesLen = readUint32(rawBuffer, offset);
    offset += 4;
    const updatesData = rawBuffer.slice(offset, offset + updatesLen);

    console.log('');
    console.log('5. Parsed snapshot response:');
    console.log('   snapshot_update_id:', snapshotUpdateId);
    console.log('   snapshot_data_size:', snapshotData.length, 'bytes (decompressed)');
    console.log('   incremental_updates_count:', updatesCount);
    console.log('   incremental_updates_size:', updatesData.length, 'bytes');

    const newClientDoc = new Y.Doc();
    Y.applyUpdate(newClientDoc, snapshotData);
    if (updatesData.length > 0) {
      Y.applyUpdate(newClientDoc, updatesData);
    }

    const newClientTodos = newClientDoc.getArray('todos');
    console.log('');
    console.log('6. New client after applying snapshot + updates:');
    console.log('   Number of todos:', newClientTodos.length);
    console.log('   Expected:', NUM_UPDATES + 1);

    if (newClientTodos.length === NUM_UPDATES + 1) {
      console.log('');
      console.log('SUCCESS: Snapshot + incremental merge works correctly!');
    } else {
      console.log('');
      console.log('FAIL: Todo count mismatch!');
    }

    const compressionRatio = docInfo.snapshot ? (docInfo.snapshot.size / docInfo.state_length * 100).toFixed(1) : 'N/A';
    const totalDownloaded = snapshotData.length + updatesData.length;
    const savedBytes = docInfo.state_length - totalDownloaded;
    const savedPercent = ((1 - totalDownloaded / docInfo.state_length) * 100).toFixed(1);

    console.log('');
    console.log('========================================');
    console.log('PERFORMANCE SUMMARY');
    console.log('========================================');
    console.log('Full state size (no snapshot):', docInfo.state_length, 'bytes');
    console.log('Snapshot (compressed):', docInfo.snapshot?.size || 'N/A', 'bytes');
    console.log('Snapshot + incremental (actual):', totalDownloaded, 'bytes');
    console.log('Compression ratio:', compressionRatio, '%');
    console.log('Savings:', savedBytes, 'bytes (', savedPercent, '% )');
    console.log('');
    console.log('The bigger the document, the bigger the savings!');
    console.log('Snapshot updates are only downloaded once, then client uses state vector diff.');
  } else {
    console.log('No snapshot available, got full state instead');
  }

  console.log('');
  console.log('7. Testing /sync/:docId/snapshot endpoint...');
  const snapDirectRes = await fetch('http://localhost:3000/sync/snapshot-test2/snapshot');
  if (snapDirectRes.ok) {
    const snapDirectData = new Uint8Array(await snapDirectRes.arrayBuffer());
    console.log('   Got snapshot, decompressed size:', snapDirectData.length, 'bytes');
    console.log('   X-Compressed-Size:', snapDirectRes.headers.get('X-Compressed-Size'), 'bytes (stored in DB)');
    console.log('   X-Original-Size:', snapDirectRes.headers.get('X-Original-Size'), 'bytes');
  } else {
    console.log('   No snapshot available yet');
  }

  doc.destroy();
}

testSnapshot().catch(console.error);

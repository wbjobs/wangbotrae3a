const Y = require('yjs');

function computeTextDiff(oldText, newText) {
  let prefixLen = 0;
  const minLen = Math.min(oldText.length, newText.length);
  while (prefixLen < minLen && oldText[prefixLen] === newText[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < oldText.length - prefixLen &&
    suffixLen < newText.length - prefixLen &&
    oldText[oldText.length - 1 - suffixLen] === newText[newText.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const deleteLen = oldText.length - prefixLen - suffixLen;
  const insertText = newText.substring(prefixLen, newText.length - suffixLen);

  return { pos: prefixLen, deleteLen, insertText };
}

class CRDTSyncEngine {
  constructor(docId) {
    this.docId = docId;
    this.ydoc = new Y.Doc();
    this.ytodos = this.ydoc.getArray('todos');
    this.isOnline = navigator.onLine;
    this.syncInterval = null;
    this.pendingLocalUpdates = [];
    this.syncInProgress = false;
    this.onStateChange = null;
    this.onSyncStatusChange = null;
    this.SYNC_INTERVAL_MS = 5000;
    this.STORAGE_KEY = `crdt-todo-${docId}`;
    this.SNAPSHOT_KEY = `crdt-snapshot-${docId}`;
    this.LAST_UPDATE_KEY = `crdt-lastupdate-${docId}`;
    this.lastSnapshotUpdateId = 0;

    this._initOfflineStorage();
    this._initNetworkListeners();
    this._initDocObserver();
  }

  _initOfflineStorage() {
    try {
      const saved = localStorage.getItem(this.STORAGE_KEY);
      if (saved) {
        const state = Uint8Array.from(JSON.parse(saved));
        Y.applyUpdate(this.ydoc, state);
      }
    } catch (e) {
      console.warn('Failed to load offline state:', e);
    }

    try {
      const snapshotId = localStorage.getItem(this.SNAPSHOT_KEY);
      if (snapshotId) this.lastSnapshotUpdateId = parseInt(snapshotId, 10);
    } catch (e) {}
  }

  _saveOfflineState() {
    try {
      const state = Y.encodeStateAsUpdate(this.ydoc);
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(Array.from(state)));
    } catch (e) {
      console.warn('Failed to save offline state:', e);
    }
  }

  _initNetworkListeners() {
    window.addEventListener('online', () => {
      this.isOnline = true;
      this._notifySyncStatus('online');
      this.sync();
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this._notifySyncStatus('offline');
    });

    this._notifySyncStatus(this.isOnline ? 'online' : 'offline');
  }

  _initDocObserver() {
    this.ydoc.on('update', (update, origin) => {
      this._saveOfflineState();

      if (origin !== 'remote') {
        this.pendingLocalUpdates.push(new Uint8Array(update));
        if (this.isOnline) {
          this._pushUpdates();
        }
      }

      if (this.onStateChange) {
        this.onStateChange(this.getTodos());
      }
    });
  }

  _notifySyncStatus(status) {
    if (this.onSyncStatusChange) {
      this.onSyncStatusChange(status);
    }
  }

  getPendingCount() {
    return this.pendingLocalUpdates.length;
  }

  async init() {
    if (this.isOnline) {
      try {
        await this._ensureDocument();
        await this.pullAndMerge();
      } catch (e) {
        console.warn('Init sync failed, working offline:', e);
      }
    }

    if (this.onStateChange) {
      this.onStateChange(this.getTodos());
    }

    this.startPeriodicSync();
  }

  async _ensureDocument() {
    const res = await fetch(`/sync/${this.docId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create' })
    });

    if (!res.ok && res.status !== 200) {
      throw new Error(`Failed to ensure document: ${res.status}`);
    }
  }

  _readUint32(buffer, offset) {
    return (buffer[offset] << 24) |
           (buffer[offset + 1] << 16) |
           (buffer[offset + 2] << 8) |
           buffer[offset + 3];
  }

  _parseSnapshotAndUpdatesResponse(buffer) {
    if (buffer.length < 1) return null;

    let offset = 0;
    const hasSnapshot = buffer[offset] === 0x01;
    offset += 1;

    if (!hasSnapshot) {
      return { hasSnapshot: false, fullState: buffer.slice(offset) };
    }

    const snapshotUpdateId = this._readUint32(buffer, offset);
    offset += 4;

    const snapshotLen = this._readUint32(buffer, offset);
    offset += 4;

    if (offset + snapshotLen > buffer.length) return null;
    const snapshotData = buffer.slice(offset, offset + snapshotLen);
    offset += snapshotLen;

    const updatesCount = this._readUint32(buffer, offset);
    offset += 4;

    const updatesLen = this._readUint32(buffer, offset);
    offset += 4;

    if (offset + updatesLen > buffer.length) return null;
    const updatesData = buffer.slice(offset, offset + updatesLen);

    return {
      hasSnapshot: true,
      snapshotUpdateId,
      snapshotData,
      updatesCount,
      updatesData
    };
  }

  async _pullSnapshotAndUpdates() {
    const res = await fetch(`/sync/${this.docId}/snapshot-and-updates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array([0])
    });

    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Snapshot pull failed: ${res.status}`);

    const hasSnapshot = res.headers.get('X-Has-Snapshot') === 'true';
    const snapshotUpdateId = parseInt(res.headers.get('X-Snapshot-Update-Id') || '0', 10);
    const lastUpdateId = parseInt(res.headers.get('X-Last-Update-Id') || '0', 10);

    const rawBuffer = new Uint8Array(await res.arrayBuffer());

    if (!hasSnapshot) {
      const sv = Y.encodeStateVector(this.ydoc);
      return {
        type: 'no_snapshot',
        state: rawBuffer,
        lastUpdateId,
        snapshotUpdateId: 0
      };
    }

    const parsed = this._parseSnapshotAndUpdatesResponse(rawBuffer);
    if (!parsed) {
      throw new Error('Failed to parse snapshot response');
    }

    return {
      type: 'snapshot',
      snapshotData: parsed.snapshotData,
      snapshotUpdateId: parsed.snapshotUpdateId,
      updatesData: parsed.updatesData,
      updatesCount: parsed.updatesCount,
      lastUpdateId
    };
  }

  async pullAndMerge() {
    if (this.syncInProgress) return;
    this.syncInProgress = true;
    this._notifySyncStatus('syncing');

    try {
      const localSv = Y.encodeStateVector(this.ydoc);
      const isEmptyDoc = localSv.length <= 1;
      const needsFullSync = isEmptyDoc || this.lastSnapshotUpdateId === 0;

      if (needsFullSync) {
        const result = await this._pullSnapshotAndUpdates();
        if (!result) {
          this.syncInProgress = false;
          this._notifySyncStatus('online');
          return;
        }

        if (result.type === 'snapshot') {
          const tempDoc = new Y.Doc();
          Y.applyUpdate(tempDoc, result.snapshotData);

          if (result.updatesData && result.updatesData.length > 0) {
            Y.applyUpdate(tempDoc, result.updatesData);
          }

          const mergedSv = Y.encodeStateVector(tempDoc);
          const diffFromLocal = Y.encodeStateAsUpdate(this.ydoc, mergedSv);

          this.ydoc.destroy();
          this.ydoc = new Y.Doc();
          this.ytodos = this.ydoc.getArray('todos');

          const fullState = Y.encodeStateAsUpdate(tempDoc);
          Y.applyUpdate(this.ydoc, fullState);

          if (diffFromLocal.length > 2) {
            Y.applyUpdate(this.ydoc, diffFromLocal);
          }

          this.lastSnapshotUpdateId = result.snapshotUpdateId;
          localStorage.setItem(this.SNAPSHOT_KEY, String(result.snapshotUpdateId));
          localStorage.setItem(this.LAST_UPDATE_KEY, String(result.lastUpdateId));

          tempDoc.destroy();
        } else {
          Y.applyUpdate(this.ydoc, result.state, 'remote');
          if (result.snapshotUpdateId > 0) {
            this.lastSnapshotUpdateId = result.snapshotUpdateId;
            localStorage.setItem(this.SNAPSHOT_KEY, String(result.snapshotUpdateId));
          }
        }

        this._saveOfflineState();
      } else {
        const svBuffer = new Uint8Array(localSv);
        const diffRes = await fetch(`/sync/${this.docId}/diff`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: svBuffer
        });

        if (diffRes.status === 404) {
          this.syncInProgress = false;
          this._notifySyncStatus('online');
          return;
        }

        if (!diffRes.ok) {
          throw new Error(`Diff pull failed: ${diffRes.status}`);
        }

        const diffBuffer = new Uint8Array(await diffRes.arrayBuffer());
        const hasDiff = diffRes.headers.get('X-Has-Diff') === 'true';
        const diffType = diffRes.headers.get('X-Diff-Type');
        const snapshotUpdateId = parseInt(diffRes.headers.get('X-Snapshot-Update-Id') || '0', 10);

        if (hasDiff && diffBuffer.length > 0) {
          Y.applyUpdate(this.ydoc, diffBuffer, 'remote');
          this._saveOfflineState();

          if (snapshotUpdateId > this.lastSnapshotUpdateId) {
            this.lastSnapshotUpdateId = snapshotUpdateId;
            localStorage.setItem(this.SNAPSHOT_KEY, String(snapshotUpdateId));
          }
        }
      }

      this._notifySyncStatus('online');
    } catch (e) {
      console.warn('Pull failed:', e);
      this._notifySyncStatus(this.isOnline ? 'online' : 'offline');
    } finally {
      this.syncInProgress = false;
    }
  }

  async _pushUpdates() {
    if (this.pendingLocalUpdates.length === 0) return;
    if (!this.isOnline) return;

    const updatesToSend = [...this.pendingLocalUpdates];
    this.pendingLocalUpdates = [];

    for (const update of updatesToSend) {
      try {
        const res = await fetch(`/sync/${this.docId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: update
        });

        if (!res.ok) {
          console.warn('Push failed, re-queuing update');
          this.pendingLocalUpdates.unshift(update);
          break;
        }
      } catch (e) {
        console.warn('Push error, re-queuing update');
        this.pendingLocalUpdates.unshift(update);
        break;
      }
    }
  }

  async sync() {
    if (!this.isOnline) return;

    try {
      await this.pullAndMerge();
      await this._pushUpdates();
    } catch (e) {
      console.warn('Sync error:', e);
    }
  }

  startPeriodicSync() {
    if (this.syncInterval) clearInterval(this.syncInterval);
    this.syncInterval = setInterval(() => {
      if (this.isOnline) {
        this.sync();
      }
    }, this.SYNC_INTERVAL_MS);
  }

  stopPeriodicSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  addTodo(text) {
    const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const todoMap = new Y.Map();
    todoMap.set('id', id);
    const ytext = new Y.Text();
    ytext.insert(0, text);
    todoMap.set('text', ytext);
    todoMap.set('completed', false);
    todoMap.set('createdAt', Date.now());
    todoMap.set('updatedAt', Date.now());
    this.ytodos.push([todoMap]);
  }

  toggleTodo(todoId) {
    for (let i = 0; i < this.ytodos.length; i++) {
      const todo = this.ytodos.get(i);
      if (todo.get('id') === todoId) {
        todo.set('completed', !todo.get('completed'));
        todo.set('updatedAt', Date.now());
        break;
      }
    }
  }

  updateTodoText(todoId, newText) {
    for (let i = 0; i < this.ytodos.length; i++) {
      const todo = this.ytodos.get(i);
      if (todo.get('id') === todoId) {
        const ytext = todo.get('text');
        if (ytext && ytext instanceof Y.Text) {
          const oldText = ytext.toString();
          if (oldText === newText) return;
          const diff = computeTextDiff(oldText, newText);
          if (diff.deleteLen > 0) {
            ytext.delete(diff.pos, diff.deleteLen);
          }
          if (diff.insertText.length > 0) {
            ytext.insert(diff.pos, diff.insertText);
          }
        } else {
          const newYtext = new Y.Text();
          newYtext.insert(0, newText);
          todo.set('text', newYtext);
        }
        todo.set('updatedAt', Date.now());
        break;
      }
    }
  }

  deleteTodo(todoId) {
    for (let i = 0; i < this.ytodos.length; i++) {
      const todo = this.ytodos.get(i);
      if (todo.get('id') === todoId) {
        this.ytodos.delete(i);
        break;
      }
    }
  }

  clearCompleted() {
    const indices = [];
    for (let i = 0; i < this.ytodos.length; i++) {
      const todo = this.ytodos.get(i);
      if (todo.get('completed')) {
        indices.push(i);
      }
    }
    for (let i = indices.length - 1; i >= 0; i--) {
      this.ytodos.delete(indices[i]);
    }
  }

  _getTextFromTodo(todo) {
    const textVal = todo.get('text');
    if (textVal && typeof textVal === 'object' && textVal.toString) {
      return textVal.toString();
    }
    return String(textVal || '');
  }

  getTodos() {
    const todos = [];
    for (let i = 0; i < this.ytodos.length; i++) {
      const todo = this.ytodos.get(i);
      todos.push({
        id: todo.get('id'),
        text: this._getTextFromTodo(todo),
        completed: todo.get('completed'),
        createdAt: todo.get('createdAt'),
        updatedAt: todo.get('updatedAt')
      });
    }
    return todos.sort((a, b) => a.createdAt - b.createdAt);
  }

  destroy() {
    this.stopPeriodicSync();
    this.ydoc.destroy();
  }
}

class TodoApp {
  constructor() {
    this.engine = null;
    this.currentFilter = 'all';
    this._bindElements();
    this._bindEvents();
  }

  _bindElements() {
    this.docIdInput = document.getElementById('docIdInput');
    this.joinBtn = document.getElementById('joinBtn');
    this.newDocBtn = document.getElementById('newDocBtn');
    this.todoContainer = document.getElementById('todoContainer');
    this.welcomeMsg = document.getElementById('welcomeMsg');
    this.docTitle = document.getElementById('docTitle');
    this.todoInput = document.getElementById('todoInput');
    this.addBtn = document.getElementById('addBtn');
    this.todoList = document.getElementById('todoList');
    this.todoCount = document.getElementById('todoCount');
    this.clearCompletedBtn = document.getElementById('clearCompletedBtn');
    this.syncNowBtn = document.getElementById('syncNowBtn');
    this.syncInfo = document.getElementById('syncInfo');
    this.statusDot = document.getElementById('statusDot');
    this.statusText = document.getElementById('statusText');
    this.offlineQueue = document.getElementById('offlineQueue');
    this.pendingCount = document.getElementById('pendingCount');
    this.filterBtns = document.querySelectorAll('.filter-btn');
  }

  _bindEvents() {
    this.joinBtn.addEventListener('click', () => this._joinDocument());
    this.newDocBtn.addEventListener('click', () => this._createNewDocument());
    this.addBtn.addEventListener('click', () => this._addTodo());
    this.todoInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._addTodo();
    });
    this.clearCompletedBtn.addEventListener('click', () => {
      if (this.engine) this.engine.clearCompleted();
    });
    this.syncNowBtn.addEventListener('click', () => {
      if (this.engine) this.engine.sync();
    });
    this.filterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        this.filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentFilter = btn.dataset.filter;
        this._renderTodos();
      });
    });
    this.docIdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._joinDocument();
    });
  }

  _generateId() {
    return 'todo-' + Math.random().toString(36).substr(2, 8);
  }

  async _joinDocument() {
    const docId = this.docIdInput.value.trim();
    if (!docId) return;
    await this._openDocument(docId);
  }

  async _createNewDocument() {
    const docId = this._generateId();
    this.docIdInput.value = docId;
    await this._openDocument(docId);
  }

  async _openDocument(docId) {
    if (this.engine) {
      this.engine.destroy();
    }

    this.engine = new CRDTSyncEngine(docId);

    this.engine.onStateChange = (todos) => this._renderTodos();
    this.engine.onSyncStatusChange = (status) => this._updateSyncStatus(status);

    this.todoContainer.style.display = 'block';
    this.welcomeMsg.style.display = 'none';
    this.docTitle.textContent = `清单: ${docId}`;

    await this.engine.init();
  }

  _addTodo() {
    const text = this.todoInput.value.trim();
    if (!text || !this.engine) return;
    this.engine.addTodo(text);
    this.todoInput.value = '';
  }

  _renderTodos() {
    if (!this.engine) return;

    const allTodos = this.engine.getTodos();
    let filtered = allTodos;

    if (this.currentFilter === 'active') {
      filtered = allTodos.filter(t => !t.completed);
    } else if (this.currentFilter === 'completed') {
      filtered = allTodos.filter(t => t.completed);
    }

    this.todoList.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = allTodos.length === 0 ? '暂无任务，添加一个吧！' : '当前筛选下无任务';
      this.todoList.appendChild(empty);
    } else {
      filtered.forEach(todo => {
        const li = document.createElement('li');
        li.className = 'todo-item';

        const checkbox = document.createElement('div');
        checkbox.className = `todo-checkbox ${todo.completed ? 'checked' : ''}`;
        checkbox.addEventListener('click', () => this.engine.toggleTodo(todo.id));

        const textSpan = document.createElement('span');
        textSpan.className = `todo-text ${todo.completed ? 'completed' : ''}`;
        textSpan.textContent = todo.text;

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'todo-delete';
        deleteBtn.textContent = '✕';
        deleteBtn.addEventListener('click', () => this.engine.deleteTodo(todo.id));

        li.appendChild(checkbox);
        li.appendChild(textSpan);
        li.appendChild(deleteBtn);
        this.todoList.appendChild(li);
      });
    }

    const activeCount = allTodos.filter(t => !t.completed).length;
    const totalCount = allTodos.length;
    this.todoCount.textContent = `${activeCount} 项进行中 / 共 ${totalCount} 项`;

    const pending = this.engine.getPendingCount();
    if (pending > 0) {
      this.offlineQueue.style.display = 'block';
      this.pendingCount.textContent = pending;
    } else {
      this.offlineQueue.style.display = 'none';
    }
  }

  _updateSyncStatus(status) {
    this.statusDot.className = 'status-dot';

    switch (status) {
      case 'online':
        this.statusDot.classList.add('online');
        this.statusText.textContent = '在线';
        this.syncInfo.textContent = '已同步';
        break;
      case 'offline':
        this.statusDot.classList.add('offline');
        this.statusText.textContent = '离线';
        this.syncInfo.textContent = '离线模式';
        break;
      case 'syncing':
        this.statusDot.classList.add('syncing');
        this.statusText.textContent = '同步中';
        this.syncInfo.textContent = '同步中...';
        break;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new TodoApp();
});

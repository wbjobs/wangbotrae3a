import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { DatabaseSchema, SchemaDiffResult, MigrationScript } from './types';

if (!window.electronAPI) {
  const DEMO_SOURCE: DatabaseSchema = {
    filePath: 'demo_source.db',
    tables: [
      {
        name: 'users',
        sql: 'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)',
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false },
          { name: 'email', type: 'TEXT', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'created_at', type: 'DATETIME', notNull: false, defaultValue: 'CURRENT_TIMESTAMP', primaryKey: false },
        ],
        foreignKeys: [],
      },
      {
        name: 'orders',
        sql: 'CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), amount REAL)',
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'user_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'amount', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false },
        ],
        foreignKeys: [
          { from: 'user_id', table: 'users', to: 'id' },
        ],
      },
    ],
    indexes: [
      { name: 'idx_users_email', tableName: 'users', sql: 'CREATE INDEX idx_users_email ON users(email)', unique: false, columns: ['email'] },
    ],
    triggers: [
      { name: 'trg_users_insert', tableName: 'users', sql: 'CREATE TRIGGER trg_users_insert AFTER INSERT ON users BEGIN SELECT 1; END', event: 'INSERT', timing: 'AFTER' },
    ],
  };

  const DEMO_TARGET: DatabaseSchema = {
    filePath: 'demo_target.db',
    tables: [
      {
        name: 'users',
        sql: 'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, phone TEXT)',
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false },
          { name: 'email', type: 'TEXT', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'created_at', type: 'DATETIME', notNull: false, defaultValue: 'CURRENT_TIMESTAMP', primaryKey: false },
          { name: 'phone', type: 'TEXT', notNull: false, defaultValue: null, primaryKey: false },
        ],
        foreignKeys: [],
      },
      {
        name: 'orders',
        sql: "CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), amount REAL, status TEXT DEFAULT 'pending')",
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'user_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'amount', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'status', type: 'TEXT', notNull: false, defaultValue: "'pending'", primaryKey: false },
        ],
        foreignKeys: [
          { from: 'user_id', table: 'users', to: 'id' },
        ],
      },
      {
        name: 'products',
        sql: 'CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL)',
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false },
          { name: 'price', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false },
        ],
        foreignKeys: [],
      },
      {
        name: 'order_items',
        sql: 'CREATE TABLE order_items (id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id), product_id INTEGER REFERENCES products(id), quantity INTEGER)',
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'order_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'product_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false },
          { name: 'quantity', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false },
        ],
        foreignKeys: [
          { from: 'order_id', table: 'orders', to: 'id' },
          { from: 'product_id', table: 'products', to: 'id' },
        ],
      },
    ],
    indexes: [
      { name: 'idx_users_email', tableName: 'users', sql: 'CREATE INDEX idx_users_email ON users(email)', unique: false, columns: ['email'] },
      { name: 'idx_users_phone', tableName: 'users', sql: 'CREATE INDEX idx_users_phone ON users(phone)', unique: false, columns: ['phone'] },
    ],
    triggers: [
      { name: 'trg_users_insert', tableName: 'users', sql: 'CREATE TRIGGER trg_users_insert AFTER INSERT ON users BEGIN SELECT 1; END', event: 'INSERT', timing: 'AFTER' },
    ],
  };

  const schemaStore = new Map<string, DatabaseSchema>();
  schemaStore.set('demo_source.db', DEMO_SOURCE);
  schemaStore.set('demo_target.db', DEMO_TARGET);

  let selectCounter = 0;
  const demoFiles = ['demo_source.db', 'demo_target.db'];

  window.electronAPI = {
    selectFile: async () => {
      const filePath = demoFiles[selectCounter % demoFiles.length];
      selectCounter++;
      return filePath;
    },
    extractSchema: async (filePath: string) => {
      await new Promise((r) => setTimeout(r, 300));
      const schema = schemaStore.get(filePath);
      if (schema) return { success: true, data: schema };
      return { success: false, error: 'File not found: ' + filePath, errorType: 'UNKNOWN' };
    },
    diffSchemas: async (sourcePath: string, targetPath: string) => {
      await new Promise((r) => setTimeout(r, 500));
      return { success: true, data: (await import('./demoDiff')).default };
    },
    generateMigration: async (diff: SchemaDiffResult) => {
      const scripts: MigrationScript[] = [];
      for (const table of diff.tables) {
        if (table.status === 'added' && table.target) {
          scripts.push({ type: 'table', name: table.name, action: 'create', description: `Create table "${table.name}"`, sql: table.target.sql + ';' });
        }
        if (table.status === 'modified') {
          for (const col of table.columnDiffs) {
            if (col.status === 'added' && col.target) {
              scripts.push({ type: 'table', name: table.name, action: 'alter', description: `Add column "${col.name}" to table "${table.name}"`, sql: `ALTER TABLE "${table.name}" ADD COLUMN "${col.name}" ${col.target.type};` });
            }
          }
        }
      }
      for (const idx of diff.indexes) {
        if (idx.status === 'added' && idx.target) {
          scripts.push({ type: 'index', name: idx.name, action: 'create', description: `Create index "${idx.name}"`, sql: idx.target.sql + ';' });
        }
      }
      return { success: true, data: scripts };
    },
    saveMigration: async (sql: string) => {
      const blob = new Blob([sql], { type: 'text/sql' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'migration.sql';
      a.click();
      URL.revokeObjectURL(url);
      return { success: true };
    },
    getMigrationHistory: async (filePath: string) => {
      const records: any[] = [];
      return {
        success: true,
        data: {
          records,
          hasMigrationsTable: false,
        },
      };
    },
    generateRollbackScripts: async (diff: any, scripts: any[]) => {
      return {
        success: true,
        data: scripts.map((s: any) => ({
          ...s,
          rollbackSql: `-- Rollback: ${s.description}\n-- This SQL would revert the migration`,
        })),
      };
    },
    applyMigrations: async (targetPath: string, scripts: any[], sourcePath: string) => {
      await new Promise((r) => setTimeout(r, 1500));
      alert('Demo mode: Migration would be applied to the target database in Electron mode.');
      return { success: true };
    },
    rollbackMigration: async (targetPath: string) => {
      await new Promise((r) => setTimeout(r, 1500));
      alert('Demo mode: Last migration would be rolled back in Electron mode.');
      return { success: true, rolledBack: { description: 'Demo migration rollback' } };
    },
  };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

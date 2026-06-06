import { SchemaDiffResult } from './types';

const demoDiff: SchemaDiffResult = {
  tables: [
    {
      name: 'order_items',
      status: 'added',
      target: {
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
      columnDiffs: [
        { name: 'id', status: 'added', target: { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true } },
        { name: 'order_id', status: 'added', target: { name: 'order_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false } },
        { name: 'product_id', status: 'added', target: { name: 'product_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false } },
        { name: 'quantity', status: 'added', target: { name: 'quantity', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false } },
      ],
    },
    {
      name: 'orders',
      status: 'modified',
      source: {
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
      target: {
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
      columnDiffs: [
        { name: 'amount', status: 'unchanged', source: { name: 'amount', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false }, target: { name: 'amount', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false } },
        { name: 'id', status: 'unchanged', source: { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true }, target: { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true } },
        { name: 'status', status: 'added', target: { name: 'status', type: 'TEXT', notNull: false, defaultValue: "'pending'", primaryKey: false } },
        { name: 'user_id', status: 'unchanged', source: { name: 'user_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false }, target: { name: 'user_id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: false } },
      ],
    },
    {
      name: 'products',
      status: 'added',
      target: {
        name: 'products',
        sql: 'CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL)',
        columns: [
          { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true },
          { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false },
          { name: 'price', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false },
        ],
        foreignKeys: [],
      },
      columnDiffs: [
        { name: 'id', status: 'added', target: { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true } },
        { name: 'name', status: 'added', target: { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false } },
        { name: 'price', status: 'added', target: { name: 'price', type: 'REAL', notNull: false, defaultValue: null, primaryKey: false } },
      ],
    },
    {
      name: 'users',
      status: 'modified',
      source: {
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
      target: {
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
      columnDiffs: [
        { name: 'created_at', status: 'unchanged', source: { name: 'created_at', type: 'DATETIME', notNull: false, defaultValue: 'CURRENT_TIMESTAMP', primaryKey: false }, target: { name: 'created_at', type: 'DATETIME', notNull: false, defaultValue: 'CURRENT_TIMESTAMP', primaryKey: false } },
        { name: 'email', status: 'unchanged', source: { name: 'email', type: 'TEXT', notNull: false, defaultValue: null, primaryKey: false }, target: { name: 'email', type: 'TEXT', notNull: false, defaultValue: null, primaryKey: false } },
        { name: 'id', status: 'unchanged', source: { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true }, target: { name: 'id', type: 'INTEGER', notNull: false, defaultValue: null, primaryKey: true } },
        { name: 'name', status: 'unchanged', source: { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false }, target: { name: 'name', type: 'TEXT', notNull: true, defaultValue: null, primaryKey: false } },
        { name: 'phone', status: 'added', target: { name: 'phone', type: 'TEXT', notNull: false, defaultValue: null, primaryKey: false } },
      ],
    },
  ],
  indexes: [
    { name: 'idx_users_email', status: 'unchanged', source: { name: 'idx_users_email', tableName: 'users', sql: 'CREATE INDEX idx_users_email ON users(email)', unique: false, columns: ['email'] }, target: { name: 'idx_users_email', tableName: 'users', sql: 'CREATE INDEX idx_users_email ON users(email)', unique: false, columns: ['email'] } },
    { name: 'idx_users_phone', status: 'added', target: { name: 'idx_users_phone', tableName: 'users', sql: 'CREATE INDEX idx_users_phone ON users(phone)', unique: false, columns: ['phone'] } },
  ],
  triggers: [
    { name: 'trg_users_insert', status: 'unchanged', source: { name: 'trg_users_insert', tableName: 'users', sql: 'CREATE TRIGGER trg_users_insert AFTER INSERT ON users BEGIN SELECT 1; END', event: 'INSERT', timing: 'AFTER' }, target: { name: 'trg_users_insert', tableName: 'users', sql: 'CREATE TRIGGER trg_users_insert AFTER INSERT ON users BEGIN SELECT 1; END', event: 'INSERT', timing: 'AFTER' } },
  ],
};

export default demoDiff;

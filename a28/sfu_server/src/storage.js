import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class Storage {
  constructor(dbPath) {
    this.dbPath = dbPath || path.join(__dirname, '..', 'data', 'teleop.db');
    this.db = null;
    this.init();
  }

  init() {
    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.createTables();
  }

  createTables() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS robots (
        id TEXT PRIMARY KEY,
        name TEXT,
        status TEXT DEFAULT 'offline',
        last_seen DATETIME,
        capabilities TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        robot_id TEXT,
        client_id TEXT,
        start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        end_time DATETIME,
        status TEXT DEFAULT 'active',
        FOREIGN KEY (robot_id) REFERENCES robots(id)
      );

      CREATE TABLE IF NOT EXISTS trajectory_points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        x REAL NOT NULL,
        y REAL NOT NULL,
        z REAL DEFAULT 0,
        yaw REAL,
        linear_velocity REAL,
        angular_velocity REAL,
        point_count INTEGER,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );

      CREATE TABLE IF NOT EXISTS control_commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        linear_x REAL,
        linear_y REAL,
        linear_z REAL,
        angular_x REAL,
        angular_y REAL,
        angular_z REAL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      );

      CREATE INDEX IF NOT EXISTS idx_trajectory_session ON trajectory_points(session_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_trajectory_robot ON trajectory_points(session_id);
      CREATE INDEX IF NOT EXISTS idx_commands_session ON control_commands(session_id, timestamp);
    `);
  }

  registerRobot(robotId, name, capabilities) {
    const stmt = this.db.prepare(`
      INSERT INTO robots (id, name, status, last_seen, capabilities)
      VALUES (?, ?, 'online', CURRENT_TIMESTAMP, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = 'online',
        last_seen = CURRENT_TIMESTAMP,
        capabilities = ?,
        name = COALESCE(EXCLUDED.name, name)
    `);
    const capStr = JSON.stringify(capabilities);
    stmt.run(robotId, name, capStr, capStr);
  }

  updateRobotStatus(robotId, status) {
    const stmt = this.db.prepare(`
      UPDATE robots SET status = ?, last_seen = CURRENT_TIMESTAMP WHERE id = ?
    `);
    stmt.run(status, robotId);
  }

  getRobot(robotId) {
    const stmt = this.db.prepare('SELECT * FROM robots WHERE id = ?');
    const row = stmt.get(robotId);
    if (row) {
      row.capabilities = JSON.parse(row.capabilities || '{}');
    }
    return row;
  }

  getAllRobots() {
    const stmt = this.db.prepare('SELECT * FROM robots ORDER BY last_seen DESC');
    const rows = stmt.all();
    return rows.map(row => ({
      ...row,
      capabilities: JSON.parse(row.capabilities || '{}')
    }));
  }

  createSession(sessionId, robotId, clientId) {
    const stmt = this.db.prepare(`
      INSERT INTO sessions (id, robot_id, client_id, status)
      VALUES (?, ?, ?, 'active')
    `);
    stmt.run(sessionId, robotId, clientId);
  }

  endSession(sessionId) {
    const stmt = this.db.prepare(`
      UPDATE sessions SET end_time = CURRENT_TIMESTAMP, status = 'ended'
      WHERE id = ?
    `);
    stmt.run(sessionId);
  }

  addTrajectoryPoint(sessionId, x, y, z, yaw, linearVel, angularVel, pointCount) {
    const stmt = this.db.prepare(`
      INSERT INTO trajectory_points (
        session_id, x, y, z, yaw, linear_velocity, angular_velocity, point_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(sessionId, x, y, z, yaw, linearVel, angularVel, pointCount);
  }

  addControlCommand(sessionId, linearX, linearY, linearZ, angularX, angularY, angularZ) {
    const stmt = this.db.prepare(`
      INSERT INTO control_commands (
        session_id, linear_x, linear_y, linear_z, angular_x, angular_y, angular_z
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(sessionId, linearX, linearY, linearZ, angularX, angularY, angularZ);
  }

  getTrajectory(sessionId, startTime, endTime) {
    let query = 'SELECT * FROM trajectory_points WHERE session_id = ?';
    const params = [sessionId];

    if (startTime) {
      query += ' AND timestamp >= ?';
      params.push(startTime);
    }
    if (endTime) {
      query += ' AND timestamp <= ?';
      params.push(endTime);
    }
    query += ' ORDER BY timestamp ASC';

    const stmt = this.db.prepare(query);
    return stmt.all(...params);
  }

  getSessions(robotId, limit = 100) {
    const stmt = this.db.prepare(`
      SELECT * FROM sessions
      WHERE robot_id = ?
      ORDER BY start_time DESC
      LIMIT ?
    `);
    return stmt.all(robotId, limit);
  }

  getSessionStats(sessionId) {
    const stmt = this.db.prepare(`
      SELECT
        COUNT(DISTINCT tp.id) as point_count,
        COUNT(DISTINCT cc.id) as command_count,
        MIN(tp.timestamp) as start_time,
        MAX(tp.timestamp) as end_time
      FROM sessions s
      LEFT JOIN trajectory_points tp ON tp.session_id = s.id
      LEFT JOIN control_commands cc ON cc.session_id = s.id
      WHERE s.id = ?
    `);
    return stmt.get(sessionId);
  }

  close() {
    if (this.db) {
      this.db.close();
    }
  }
}

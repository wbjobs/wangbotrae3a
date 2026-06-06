import React, { useState, useCallback, useRef, useEffect } from 'react';
import SmartCell from './SmartCell';

const DB_API = window.dbApi;

function App() {
  const [dbPath, setDbPath] = useState('');
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [sql, setSql] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [executionTime, setExecutionTime] = useState(null);
  const startTimeRef = useRef(null);
  const timerRef = useRef(null);
  const [elapsedTime, setElapsedTime] = useState(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

  const startTimer = useCallback(() => {
    startTimeRef.current = Date.now();
    setElapsedTime(0);
    timerRef.current = setInterval(() => {
      if (startTimeRef.current) {
        setElapsedTime(Date.now() - startTimeRef.current);
      }
    }, 100);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (startTimeRef.current) {
      setExecutionTime(Date.now() - startTimeRef.current);
      startTimeRef.current = null;
    }
  }, []);

  const handleOpenDb = useCallback(async () => {
    const res = await DB_API.openDb();
    if (res.success) {
      setDbPath(res.path);
      setError('');
      setResult(null);
      const tableRes = await DB_API.getTables();
      if (tableRes.success) {
        setTables(tableRes.data);
        setSelectedTable(null);
      }
    } else if (res.error !== 'No file selected') {
      setError(res.error);
    }
  }, []);

  const handleRunSql = useCallback(async () => {
    if (!sql.trim() || loading) return;
    setLoading(true);
    setError('');
    setResult(null);
    setExecutionTime(null);
    startTimer();
    try {
      const res = await DB_API.runSql(sql);
      if (res.success) {
        setResult(res.data);
        setError('');
      } else {
        setError(res.error);
        setResult(null);
      }
    } catch (e) {
      setError(e.message);
      setResult(null);
    } finally {
      stopTimer();
      setLoading(false);
    }
  }, [sql, loading, startTimer, stopTimer]);

  const handleCancel = useCallback(async () => {
    try {
      await DB_API.cancelQuery();
    } catch (e) {
      console.error('Cancel error:', e);
    }
  }, []);

  const handleSelectTable = useCallback(async (table) => {
    if (loading) return;
    setSelectedTable(table.name);
    const selectSql = `SELECT * FROM "${table.name}" LIMIT 100`;
    setSql(selectSql);
    setLoading(true);
    setError('');
    setResult(null);
    setExecutionTime(null);
    startTimer();
    try {
      const res = await DB_API.runSql(selectSql);
      if (res.success) {
        setResult(res.data);
      } else {
        setError(res.error);
        setResult(null);
      }
    } catch (e) {
      setError(e.message);
      setResult(null);
    } finally {
      stopTimer();
      setLoading(false);
    }
  }, [loading, startTimer, stopTimer]);

  const handleExportCsv = useCallback(async () => {
    if (!sql.trim()) return;
    const res = await DB_API.exportCsv(sql);
    if (res.success) {
      alert('Exported to: ' + res.path);
    } else {
      setError(res.error);
    }
  }, [sql]);

  const handleKeyDown = useCallback((e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleRunSql();
    }
  }, [handleRunSql]);

  const formatTime = (ms) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const columns = result && result.length > 0 ? Object.keys(result[0]) : [];

  return (
    <div className="app">
      <header className="toolbar">
        <button className="btn btn-primary" onClick={handleOpenDb}>
          Open Database
        </button>
        {dbPath && <span className="db-path">{dbPath}</span>}
        {loading && (
          <span className="loading-indicator">
            <span className="spinner"></span>
            Executing... ({formatTime(elapsedTime)})
          </span>
        )}
      </header>

      <div className="main-content">
        <aside className="sidebar">
          <h3>Tables</h3>
          {tables.length === 0 && !dbPath && (
            <p className="hint">Open a .db file to begin</p>
          )}
          <ul className="table-list">
            {tables.map((t) => (
              <li
                key={t.name}
                className={selectedTable === t.name ? 'active' : ''}
                onClick={() => !loading && handleSelectTable(t)}
              >
                <span className="table-icon">⊞</span>
                {t.name}
                <ul className="column-list">
                  {t.columns.map((c) => (
                    <li key={c.cid} className="column-item">
                      <span className="col-name">{c.name}</span>
                      <span className="col-type">{c.type}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </aside>

        <section className="workspace">
          <div className="sql-editor-area">
            <div className="sql-editor-header">
              <span>SQL Editor</span>
              <span className="shortcut-hint">Ctrl+Enter to run</span>
            </div>
            <textarea
              className="sql-editor"
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Enter SQL statement..."
              spellCheck={false}
              disabled={loading}
            />
            <div className="sql-actions">
              <button className="btn btn-primary" onClick={handleRunSql} disabled={loading}>
                {loading ? 'Running...' : 'Run (▶)'}
              </button>
              {loading && (
                <button className="btn btn-danger" onClick={handleCancel}>
                  Cancel (■)
                </button>
              )}
              <button className="btn btn-secondary" onClick={handleExportCsv} disabled={!result || result.length === 0}>
                Export CSV
              </button>
              {executionTime !== null && !loading && (
                <span className="execution-time">
                  Executed in {formatTime(executionTime)}
                </span>
              )}
            </div>
          </div>

          {error && <div className="error-bar">{error}</div>}

          <div className="result-area">
            {result && result.length > 0 && (
              <div className="result-info">
                {result.length} row{result.length > 1 ? 's' : ''}
                {executionTime !== null && ` · ${formatTime(executionTime)}`}
              </div>
            )}
            {result && result.length > 0 ? (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      {columns.map((col) => (
                        <th key={col}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.map((row, i) => (
                      <tr key={i}>
                        {columns.map((col) => (
                          <td key={col}><SmartCell value={row[col]} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : result && result.length === 0 ? (
              <p className="no-results">Query executed successfully. No rows returned.</p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}

export default App;

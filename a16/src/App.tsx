import React, { useState, useCallback, useEffect } from 'react';
import { DatabaseSchema, SchemaDiffResult, MigrationScript, TableDiff, IndexDiff, TriggerDiff, DiffStatus, MigrationHistory, MigrationRecord } from './types';

const STATUS_LABELS: Record<DiffStatus, string> = {
  added: 'NEW',
  removed: 'DEL',
  modified: 'MOD',
  unchanged: '',
};

const App: React.FC = () => {
  const [sourcePath, setSourcePath] = useState('');
  const [targetPath, setTargetPath] = useState('');
  const [sourceSchema, setSourceSchema] = useState<DatabaseSchema | null>(null);
  const [targetSchema, setTargetSchema] = useState<DatabaseSchema | null>(null);
  const [diffResult, setDiffResult] = useState<SchemaDiffResult | null>(null);
  const [migrationScripts, setMigrationScripts] = useState<MigrationScript[] | null>(null);
  const [scriptsWithRollback, setScriptsWithRollback] = useState<MigrationScript[] | null>(null);
  const [migrationHistory, setMigrationHistory] = useState<MigrationHistory | null>(null);
  const [loading, setLoading] = useState(false);
  const [applyingMigration, setApplyingMigration] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<{ type: string; diff: TableDiff | IndexDiff | TriggerDiff } | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set(['tables', 'indexes', 'triggers']));
  const [showHistory, setShowHistory] = useState(false);

  const handleSelectFile = useCallback(async (side: 'source' | 'target') => {
    try {
      const filePath = await window.electronAPI.selectFile();
      if (!filePath) return;
      if (side === 'source') setSourcePath(filePath);
      else setTargetPath(filePath);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  const handleCompare = useCallback(async () => {
    if (!sourcePath || !targetPath) return;
    setLoading(true);
    setError(null);
    setErrorType(null);
    setDiffResult(null);
    setMigrationScripts(null);
    setSelectedItem(null);

    try {
      const [srcRes, tgtRes] = await Promise.all([
        window.electronAPI.extractSchema(sourcePath),
        window.electronAPI.extractSchema(targetPath),
      ]);

      if (!srcRes.success) { setError(srcRes.error || 'Failed to read source'); setErrorType(srcRes.errorType || null); setLoading(false); return; }
      if (!tgtRes.success) { setError(tgtRes.error || 'Failed to read target'); setErrorType(tgtRes.errorType || null); setLoading(false); return; }

      setSourceSchema(srcRes.data!);
      setTargetSchema(tgtRes.data!);

      const diffRes = await window.electronAPI.diffSchemas(sourcePath, targetPath);
      if (!diffRes.success) { setError(diffRes.error || 'Diff failed'); setErrorType(diffRes.errorType || null); setLoading(false); return; }

      setDiffResult(diffRes.data!);

      const migRes = await window.electronAPI.generateMigration(diffRes.data!);
      if (migRes.success) setMigrationScripts(migRes.data!);
    } catch (e: any) {
      setError(e.message);
      setErrorType(null);
    } finally {
      setLoading(false);
    }
  }, [sourcePath, targetPath]);

  const handleSaveMigration = useCallback(async () => {
    if (!migrationScripts) return;
    const sql = migrationScripts.map((s) => `-- ${s.description}\n${s.sql}`).join('\n\n');
    await window.electronAPI.saveMigration(sql);
  }, [migrationScripts]);

  const toggleNode = useCallback((key: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const countByStatus = useCallback((items: { status: DiffStatus }[], status: DiffStatus) => {
    return items.filter((i) => i.status === status).length;
  }, []);

  const loadMigrationHistory = useCallback(async () => {
    if (!targetPath) return;
    try {
      const res = await window.electronAPI.getMigrationHistory(targetPath);
      if (res.success) {
        setMigrationHistory(res.data!);
      }
    } catch (e: any) {
      console.error('Failed to load migration history:', e);
    }
  }, [targetPath]);

  useEffect(() => {
    if (targetPath) {
      loadMigrationHistory();
    }
  }, [targetPath, loadMigrationHistory]);

  const handleApplyMigration = useCallback(async () => {
    if (!scriptsWithRollback || !targetPath || !sourcePath) return;

    if (!confirm('Are you sure you want to apply these migrations to the target database? This cannot be easily undone.')) {
      return;
    }

    setApplyingMigration(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await window.electronAPI.applyMigrations(targetPath, scriptsWithRollback, sourcePath);
      if (res.success) {
        setSuccessMessage('✅ Migration applied successfully!');
        setMigrationScripts(null);
        setScriptsWithRollback(null);
        await loadMigrationHistory();
        setTimeout(() => {
          setSuccessMessage(null);
        }, 5000);
      } else {
        setError(res.error || 'Failed to apply migration');
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setApplyingMigration(false);
    }
  }, [scriptsWithRollback, targetPath, sourcePath, loadMigrationHistory]);

  const handleRollback = useCallback(async () => {
    if (!targetPath) return;

    if (!confirm('Are you sure you want to rollback the last migration? This will revert the target database to its previous state.')) {
      return;
    }

    setRollingBack(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await window.electronAPI.rollbackMigration(targetPath);
      if (res.success) {
        setSuccessMessage(`✅ Rolled back: ${res.rolledBack?.description}`);
        await loadMigrationHistory();
        setTimeout(() => {
          setSuccessMessage(null);
        }, 5000);
      } else {
        setError(res.error || 'Failed to rollback migration');
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setRollingBack(false);
    }
  }, [targetPath, loadMigrationHistory]);

  useEffect(() => {
    if (diffResult && migrationScripts && diffResult) {
      (async () => {
        try {
          const res = await window.electronAPI.generateRollbackScripts(diffResult, migrationScripts);
          if (res.success) {
            setScriptsWithRollback(res.data!);
          }
        } catch (e) {
          console.error('Failed to generate rollback scripts:', e);
        }
      })();
    }
  }, [diffResult, migrationScripts]);

  return (
    <div className="app">
      <div className="toolbar">
        <div className="toolbar-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
            <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
          </svg>
          SQLite Schema Sync
        </div>

        <div className="file-selector-group">
          <div className="file-input-wrapper">
            <label className="source-label">Source</label>
            <span className={`file-path ${!sourcePath ? 'placeholder' : ''}`}>
              {sourcePath || 'Select source database...'}
            </span>
            <button className="btn btn-select" onClick={() => handleSelectFile('source')}>Browse</button>
          </div>

          <div className="file-input-wrapper">
            <label className="target-label">Target</label>
            <span className={`file-path ${!targetPath ? 'placeholder' : ''}`}>
              {targetPath || 'Select target database...'}
            </span>
            <button className="btn btn-select" onClick={() => handleSelectFile('target')}>Browse</button>
          </div>

          <button
            className="btn btn-primary"
            onClick={handleCompare}
            disabled={!sourcePath || !targetPath || loading}
          >
            {loading ? 'Comparing...' : 'Compare'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '8px 20px' }}>
          <div className={`error-message ${errorType === 'FILE_LOCKED' ? 'error-file-locked' : ''}`}>
            {error}
          </div>
        </div>
      )}

      {successMessage && (
        <div style={{ padding: '8px 20px' }}>
          <div className="success-message">{successMessage}</div>
        </div>
      )}

      <div className="main-content">
        {loading && (
          <div className="loading-overlay">
            <div className="spinner" />
            Comparing schemas...
          </div>
        )}

        {!loading && !diffResult && (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <ellipse cx="12" cy="5" rx="9" ry="3" />
              <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
              <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            </svg>
            <p>Select two SQLite database files and click Compare<br />to analyze schema differences</p>
          </div>
        )}

        {!loading && diffResult && (
          <div className="diff-panel">
            <TreeView
              label="Source"
              dotClass="source"
              schema={sourceSchema}
              diffResult={diffResult}
              expandedNodes={expandedNodes}
              toggleNode={toggleNode}
              onSelect={setSelectedItem}
              side="source"
            />
            <TreeView
              label="Target"
              dotClass="target"
              schema={targetSchema}
              diffResult={diffResult}
              expandedNodes={expandedNodes}
              toggleNode={toggleNode}
              onSelect={setSelectedItem}
              side="target"
            />
            <div className="detail-column">
              <div className="detail-header">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-blue)" strokeWidth="2">
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.35-4.35" />
                </svg>
                Detail
              </div>
              <div className="detail-body">
                {selectedItem ? (
                  <DetailView item={selectedItem} />
                ) : (
                  <div className="empty-state">
                    <p>Click an item in the tree to view details</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {diffResult && (
        <div className="stats-bar">
          <span className="stat-item added">
            Added: <span className="count">{countByStatus([...diffResult.tables, ...diffResult.indexes, ...diffResult.triggers], 'added')}</span>
          </span>
          <span className="stat-item removed">
            Removed: <span className="count">{countByStatus([...diffResult.tables, ...diffResult.indexes, ...diffResult.triggers], 'removed')}</span>
          </span>
          <span className="stat-item modified">
            Modified: <span className="count">{countByStatus([...diffResult.tables, ...diffResult.indexes, ...diffResult.triggers], 'modified')}</span>
          </span>
          <span style={{ flex: 1 }} />
          <span>Total: {diffResult.tables.length + diffResult.indexes.length + diffResult.triggers.length} objects</span>
        </div>
      )}

      {migrationScripts && migrationScripts.length > 0 && (
        <div className="migration-panel">
          <div className="migration-header">
            <h3>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-green)" strokeWidth="2">
                <polyline points="16 18 22 12 16 6" />
                <polyline points="8 6 2 12 8 18" />
              </svg>
              Migration Scripts ({migrationScripts.length})
            </h3>
            <div className="migration-actions">
              <button
                className="btn btn-success"
                onClick={handleApplyMigration}
                disabled={!scriptsWithRollback || applyingMigration}
                style={{ background: 'var(--accent-green)', color: 'var(--bg-primary)', borderColor: 'var(--accent-green)' }}
              >
                {applyingMigration ? 'Applying...' : 'Apply to Target'}
              </button>
              <button className="btn btn-secondary" onClick={() => {
                const sql = migrationScripts.map((s) => `-- ${s.description}\n${s.sql}`).join('\n\n');
                navigator.clipboard.writeText(sql);
              }}>Copy All</button>
              <button className="btn btn-primary" onClick={handleSaveMigration}>Save as .sql</button>
            </div>
          </div>
          <div className="migration-body">
            {migrationScripts.map((script, i) => (
              <div key={i} className="migration-script-item">
                <div className="script-header">
                  <span className={`status-badge ${script.action === 'create' ? 'added' : script.action === 'drop' ? 'removed' : 'modified'}`}>
                    {script.action.toUpperCase()}
                  </span>
                  <span className="script-desc">{script.description}</span>
                </div>
                <div className="script-body">{script.sql}</div>
                {scriptsWithRollback?.[i]?.rollbackSql && (
                  <>
                    <div className="script-header" style={{ background: 'rgba(247, 118, 142, 0.1)', marginTop: 4, borderTop: '1px solid var(--border)' }}>
                      <span className="status-badge removed">ROLLBACK</span>
                      <span className="script-desc">Revert script #{i + 1}</span>
                    </div>
                    <div className="script-body" style={{ color: 'var(--accent-red)' }}>
                      {scriptsWithRollback[i].rollbackSql}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {targetPath && (
        <div className="history-panel">
          <div className="history-header" onClick={() => setShowHistory(!showHistory)} style={{ cursor: 'pointer' }}>
            <h3>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              Migration History
              {migrationHistory && (
                <span style={{ color: 'var(--text-muted)', fontWeight: 400, marginLeft: 8 }}>
                  ({migrationHistory.records.length} applied)
                </span>
              )}
              <span style={{ marginLeft: 'auto', transition: 'transform 0.15s ease', transform: showHistory ? 'rotate(180deg)' : 'none' }}>▼</span>
            </h3>
            {migrationHistory && migrationHistory.records.length > 0 && (
              <div className="history-actions">
                <button
                  className="btn btn-secondary"
                  onClick={handleRollback}
                  disabled={rollingBack || !migrationHistory.hasMigrationsTable || migrationHistory.records.length === 0}
                >
                  {rollingBack ? 'Rolling back...' : '↩ One-Click Rollback'}
                </button>
              </div>
            )}
          </div>
          {showHistory && migrationHistory && migrationHistory.records.length > 0 && (
            <div className="history-body">
              {migrationHistory.records.map((record) => (
                <div key={record.id} className="history-item">
                  <div className="history-item-header">
                    <span className="history-id">#{record.id}</span>
                    <span className="history-desc">{record.description}</span>
                    <span className="history-time">{new Date(record.appliedAt).toLocaleString()}</span>
                  </div>
                  <div className="history-item-sql">{record.scriptSql}</div>
                </div>
              ))}
            </div>
          )}
          {showHistory && migrationHistory && migrationHistory.records.length === 0 && (
            <div className="history-empty">
              No migrations applied yet.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface TreeViewProps {
  label: string;
  dotClass: string;
  schema: DatabaseSchema | null;
  diffResult: SchemaDiffResult;
  expandedNodes: Set<string>;
  toggleNode: (key: string) => void;
  onSelect: (item: { type: string; diff: TableDiff | IndexDiff | TriggerDiff }) => void;
  side: 'source' | 'target';
}

const TreeView: React.FC<TreeViewProps> = ({ label, dotClass, schema, diffResult, expandedNodes, toggleNode, onSelect, side }) => {
  if (!schema) return null;

  const tableDiffs = diffResult.tables;
  const indexDiffs = diffResult.indexes;
  const triggerDiffs = diffResult.triggers;

  return (
    <div className="tree-column">
      <div className="tree-header">
        <span className={`dot ${dotClass}`} />
        {label}
        <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 11 }}>
          — {schema.filePath.split(/[\\/]/).pop()}
        </span>
      </div>
      <div className="tree-body">
        <TreeNode
          label="Tables"
          icon="⊞"
          expanded={expandedNodes.has('tables')}
          onToggle={() => toggleNode('tables')}
          count={tableDiffs.length}
        >
          {tableDiffs.map((td) => (
            <TreeNode
              key={td.name}
              label={td.name}
              icon="⊞"
              status={td.status}
              expanded={expandedNodes.has(`table-${td.name}`)}
              onToggle={() => toggleNode(`table-${td.name}`)}
              onClick={() => onSelect({ type: 'table', diff: td })}
            >
              {td.columnDiffs.map((cd) => (
                <div
                  key={cd.name}
                  className="tree-node-header"
                  style={{ paddingLeft: 8 }}
                  onClick={() => onSelect({ type: 'table', diff: td })}
                >
                  <span className="icon" style={{ color: 'var(--accent-yellow)' }}>◦</span>
                  <span className="name">
                    {cd.name}
                    {(side === 'source' ? cd.source : cd.target) && (
                      <span className="column-type">
                        {' '}({(side === 'source' ? cd.source : cd.target)!.type})
                      </span>
                    )}
                  </span>
                  {cd.status !== 'unchanged' && (
                    <span className={`status-badge ${cd.status}`}>{STATUS_LABELS[cd.status]}</span>
                  )}
                </div>
              ))}
            </TreeNode>
          ))}
        </TreeNode>

        <TreeNode
          label="Indexes"
          icon="◫"
          expanded={expandedNodes.has('indexes')}
          onToggle={() => toggleNode('indexes')}
          count={indexDiffs.length}
        >
          {indexDiffs.map((id) => (
            <div
              key={id.name}
              className="tree-node-header"
              onClick={() => onSelect({ type: 'index', diff: id })}
            >
              <span className="icon" style={{ color: 'var(--accent-purple)' }}>◫</span>
              <span className="name">{id.name}</span>
              {id.status !== 'unchanged' && (
                <span className={`status-badge ${id.status}`}>{STATUS_LABELS[id.status]}</span>
              )}
            </div>
          ))}
        </TreeNode>

        <TreeNode
          label="Triggers"
          icon="⚡"
          expanded={expandedNodes.has('triggers')}
          onToggle={() => toggleNode('triggers')}
          count={triggerDiffs.length}
        >
          {triggerDiffs.map((td) => (
            <div
              key={td.name}
              className="tree-node-header"
              onClick={() => onSelect({ type: 'trigger', diff: td })}
            >
              <span className="icon" style={{ color: 'var(--accent-yellow)' }}>⚡</span>
              <span className="name">{td.name}</span>
              {td.status !== 'unchanged' && (
                <span className={`status-badge ${td.status}`}>{STATUS_LABELS[td.status]}</span>
              )}
            </div>
          ))}
        </TreeNode>
      </div>
    </div>
  );
};

interface TreeNodeProps {
  label: string;
  icon?: string;
  status?: DiffStatus;
  expanded?: boolean;
  count?: number;
  onToggle?: () => void;
  onClick?: () => void;
  children?: React.ReactNode;
}

const TreeNode: React.FC<TreeNodeProps> = ({ label, icon, status, expanded, count, onToggle, onClick, children }) => {
  const hasChildren = !!children;
  return (
    <div className="tree-node">
      <div
        className={`tree-node-header ${expanded ? 'expanded' : ''}`}
        onClick={hasChildren ? onToggle : onClick}
      >
        {hasChildren && <span className="chevron">▶</span>}
        {!hasChildren && <span style={{ width: 14 }} />}
        {icon && <span className="icon">{icon}</span>}
        <span className="name">{label}</span>
        {count !== undefined && (
          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{count}</span>
        )}
        {status && status !== 'unchanged' && (
          <span className={`status-badge ${status}`}>{STATUS_LABELS[status]}</span>
        )}
      </div>
      {expanded && hasChildren && <div className="tree-children">{children}</div>}
    </div>
  );
};

interface DetailViewProps {
  item: { type: string; diff: TableDiff | IndexDiff | TriggerDiff };
}

const DetailView: React.FC<DetailViewProps> = ({ item }) => {
  const { type, diff } = item;

  if (type === 'table') {
    const td = diff as TableDiff;
    return (
      <>
        <div className="detail-section">
          <div className="detail-section-title">Table — {td.name}</div>
          <div className="detail-row">
            <span className="label">Status</span>
            <span className={`status-badge ${td.status}`}>{td.status}</span>
          </div>
          {td.source && (
            <div className="detail-row">
              <span className="label">Source SQL</span>
              <span className="value mono">{td.source.sql}</span>
            </div>
          )}
          {td.target && (
            <div className="detail-row">
              <span className="label">Target SQL</span>
              <span className="value mono">{td.target.sql}</span>
            </div>
          )}
        </div>
        <div className="detail-section">
          <div className="detail-section-title">Columns</div>
          {td.columnDiffs.map((cd) => (
            <div key={cd.name} style={{ marginBottom: 6, padding: '6px 8px', background: 'var(--bg-tertiary)', borderRadius: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 500 }}>{cd.name}</span>
                {cd.status !== 'unchanged' && (
                  <span className={`status-badge ${cd.status}`}>{STATUS_LABELS[cd.status]}</span>
                )}
              </div>
              {cd.source && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  Source: {cd.source.type}
                  {cd.source.primaryKey && <span className="column-constraint pk"> PK</span>}
                  {cd.source.notNull && <span className="column-constraint nn"> NOT NULL</span>}
                  {cd.source.defaultValue !== null && <span className="column-constraint"> DEFAULT {cd.source.defaultValue}</span>}
                </div>
              )}
              {cd.target && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  Target: {cd.target.type}
                  {cd.target.primaryKey && <span className="column-constraint pk"> PK</span>}
                  {cd.target.notNull && <span className="column-constraint nn"> NOT NULL</span>}
                  {cd.target.defaultValue !== null && <span className="column-constraint"> DEFAULT {cd.target.defaultValue}</span>}
                </div>
              )}
              {cd.changes && cd.changes.map((c, i) => (
                <div key={i} className="diff-change">{c}</div>
              ))}
            </div>
          ))}
        </div>
        {((td.source?.foreignKeys && td.source.foreignKeys.length > 0) || (td.target?.foreignKeys && td.target.foreignKeys.length > 0)) && (
          <div className="detail-section">
            <div className="detail-section-title">Foreign Keys</div>
            {(td.target?.foreignKeys || td.source?.foreignKeys || []).map((fk, i) => (
              <div key={i} className="detail-row">
                <span className="label">{fk.from}</span>
                <span className="value mono">→ {fk.table}({fk.to})</span>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  if (type === 'index') {
    const id = diff as IndexDiff;
    return (
      <div className="detail-section">
        <div className="detail-section-title">Index — {id.name}</div>
        <div className="detail-row">
          <span className="label">Status</span>
          <span className={`status-badge ${id.status}`}>{id.status}</span>
        </div>
        {id.source && (
          <>
            <div className="detail-row">
              <span className="label">Table</span>
              <span className="value">{id.source.tableName}</span>
            </div>
            <div className="detail-row">
              <span className="label">Unique</span>
              <span className="value">{id.source.unique ? 'Yes' : 'No'}</span>
            </div>
            <div className="detail-row">
              <span className="label">Source SQL</span>
              <span className="value mono">{id.source.sql}</span>
            </div>
          </>
        )}
        {id.target && (
          <>
            <div className="detail-row">
              <span className="label">Table</span>
              <span className="value">{id.target.tableName}</span>
            </div>
            <div className="detail-row">
              <span className="label">Unique</span>
              <span className="value">{id.target.unique ? 'Yes' : 'No'}</span>
            </div>
            <div className="detail-row">
              <span className="label">Target SQL</span>
              <span className="value mono">{id.target.sql}</span>
            </div>
          </>
        )}
      </div>
    );
  }

  if (type === 'trigger') {
    const td = diff as TriggerDiff;
    return (
      <div className="detail-section">
        <div className="detail-section-title">Trigger — {td.name}</div>
        <div className="detail-row">
          <span className="label">Status</span>
          <span className={`status-badge ${td.status}`}>{td.status}</span>
        </div>
        {td.source && (
          <>
            <div className="detail-row">
              <span className="label">Event</span>
              <span className="value">{td.source.timing} {td.source.event}</span>
            </div>
            <div className="detail-row">
              <span className="label">Source SQL</span>
              <span className="value mono">{td.source.sql}</span>
            </div>
          </>
        )}
        {td.target && (
          <>
            <div className="detail-row">
              <span className="label">Event</span>
              <span className="value">{td.target.timing} {td.target.event}</span>
            </div>
            <div className="detail-row">
              <span className="label">Target SQL</span>
              <span className="value mono">{td.target.sql}</span>
            </div>
          </>
        )}
      </div>
    );
  }

  return null;
};

export default App;

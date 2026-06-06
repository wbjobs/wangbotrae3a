import React, { useState, useCallback } from 'react';

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function JsonNode({ data, depth = 0 }) {
  const [expanded, setExpanded] = useState(depth < 1);
  const toggle = useCallback((e) => {
    e.stopPropagation();
    setExpanded(v => !v);
  }, []);

  if (data === null || data === undefined) {
    return <span className="json-null">null</span>;
  }

  if (typeof data === 'boolean') {
    return <span className="json-bool">{String(data)}</span>;
  }

  if (typeof data === 'number') {
    return <span className="json-number">{data}</span>;
  }

  if (typeof data === 'string') {
    return <span className="json-string">"{data}"</span>;
  }

  if (Array.isArray(data)) {
    if (data.length === 0) {
      return <span className="json-bracket">[]</span>;
    }
    return (
      <span className="json-array">
        <span className="json-toggle" onClick={toggle}>
          {expanded ? '▼' : '▶'}
        </span>
        <span className="json-bracket">[</span>
        <span className="json-count"> {data.length} items </span>
        {expanded && (
          <div className="json-children" style={{ marginLeft: `${(depth + 1) * 16}px` }}>
            {data.map((item, i) => (
              <div key={i} className="json-item">
                <span className="json-index">{i}</span>: <JsonNode data={item} depth={depth + 1} />
                {i < data.length - 1 && <span className="json-comma">,</span>}
              </div>
            ))}
          </div>
        )}
        {expanded && <span style={{ marginLeft: `${depth * 16}px` }} className="json-bracket">]</span>}
        {!expanded && <span className="json-bracket">]</span>}
      </span>
    );
  }

  if (typeof data === 'object') {
    const keys = Object.keys(data);
    if (keys.length === 0) {
      return <span className="json-bracket">{'{}'}</span>;
    }
    return (
      <span className="json-object">
        <span className="json-toggle" onClick={toggle}>
          {expanded ? '▼' : '▶'}
        </span>
        <span className="json-bracket">{'{'}</span>
        <span className="json-count"> {keys.length} keys </span>
        {expanded && (
          <div className="json-children" style={{ marginLeft: `${(depth + 1) * 16}px` }}>
            {keys.map((key, i) => (
              <div key={key} className="json-item">
                <span className="json-key">"{key}"</span>: <JsonNode data={data[key]} depth={depth + 1} />
                {i < keys.length - 1 && <span className="json-comma">,</span>}
              </div>
            ))}
          </div>
        )}
        {expanded && <span style={{ marginLeft: `${depth * 16}px` }} className="json-bracket">{'}'}</span>}
        {!expanded && <span className="json-bracket">{'}'}</span>}
      </span>
    );
  }

  return <span>{String(data)}</span>;
}

function SmartCell({ value }) {
  const [imageLoaded, setImageLoaded] = useState(false);

  if (value === null || value === undefined) {
    return <em className="null-value">NULL</em>;
  }

  if (typeof value === 'object' && value.__type === 'blob') {
    if (value.subtype === 'image') {
      return (
        <div className="cell-image">
          {!imageLoaded && <span className="image-loading">Loading...</span>}
          <img
            src={value.data}
            alt="BLOB"
            className={`blob-thumbnail ${imageLoaded ? 'loaded' : ''}`}
            onLoad={() => setImageLoaded(true)}
            title={`${value.mime} · ${formatSize(value.size)}`}
          />
          <span className="image-info">{formatSize(value.size)}</span>
        </div>
      );
    }
    return (
      <div className="cell-blob" title={`Binary data · ${formatSize(value.size)}`}>
        <span className="blob-icon">⬡</span>
        <span className="blob-label">BLOB</span>
        <span className="blob-size">{formatSize(value.size)}</span>
        <span className="blob-preview">{value.preview}</span>
      </div>
    );
  }

  if (typeof value === 'object' && value.__type === 'json') {
    return (
      <div className="cell-json">
        <span className="json-badge">JSON</span>
        <div className="json-content">
          <JsonNode data={value.parsed} />
        </div>
      </div>
    );
  }

  return <span className="cell-text">{String(value)}</span>;
}

export default SmartCell;

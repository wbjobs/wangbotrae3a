import { useState, useRef, useEffect } from 'react';

export default function TimelineSlider({
  timeline,
  currentIndex,
  onSeek,
  onRollback,
  onExitPreview,
  isPreviewMode,
  loading,
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const sliderRef = useRef(null);
  const isDragging = useRef(false);

  const totalVersions = timeline.length;
  const hasHistory = totalVersions > 0;

  const formatTime = (isoString) => {
    const d = new Date(isoString);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  const formatDate = (isoString) => {
    const d = new Date(isoString);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) {
      return 'Today';
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const handleSliderChange = (e) => {
    const index = parseInt(e.target.value, 10);
    if (!isDragging.current) {
      onSeek(index);
    }
  };

  const handleSliderMouseDown = () => {
    isDragging.current = true;
  };

  const handleSliderMouseUp = () => {
    isDragging.current = false;
  };

  if (!hasHistory) {
    return (
      <div style={styles.container}>
        <div style={styles.bar}>
          <button style={styles.toggleButton} disabled>
            📜 No History
          </button>
        </div>
      </div>
    );
  }

  const currentEntry = timeline[currentIndex] || timeline[timeline.length - 1];

  return (
    <div style={styles.container}>
      <div style={styles.bar}>
        <button
          style={styles.toggleButton}
          onClick={() => setIsExpanded(!isExpanded)}
        >
          📜 Version History {isExpanded ? '▼' : '▲'}
        </button>

        {isPreviewMode && (
          <div style={styles.previewBar}>
            <span style={styles.previewLabel}>
              👁️ Previewing: {currentEntry ? formatTime(currentEntry.timestamp) : ''}
            </span>
            <button style={styles.rollbackButton} onClick={onRollback}>
              ⏪ Rollback to this version
            </button>
            <button style={styles.exitButton} onClick={onExitPreview}>
              ✕ Exit Preview
            </button>
          </div>
        )}

        {!isPreviewMode && currentEntry && (
          <span style={styles.currentVersion}>
            Latest: {formatDate(currentEntry.timestamp)} {formatTime(currentEntry.timestamp)}
          </span>
        )}

        <span style={styles.versionCount}>
          {totalVersions} version{totalVersions !== 1 ? 's' : ''}
        </span>
      </div>

      {isExpanded && (
        <div style={styles.expanded}>
          <div style={styles.sliderRow}>
            <span style={styles.sliderLabel}>Oldest</span>
            <input
              ref={sliderRef}
              type="range"
              min={0}
              max={totalVersions - 1}
              value={currentIndex >= 0 ? currentIndex : totalVersions - 1}
              onChange={handleSliderChange}
              onMouseDown={handleSliderMouseDown}
              onMouseUp={handleSliderMouseUp}
              style={styles.slider}
            />
            <span style={styles.sliderLabel}>Latest</span>
          </div>

          {loading && (
            <div style={styles.loadingIndicator}>Loading version...</div>
          )}

          {currentEntry && (
            <div style={styles.versionInfo}>
              <div style={styles.versionInfoRow}>
                <span style={styles.versionInfoLabel}>Version:</span>
                <span style={styles.versionInfoValue}>
                  {currentIndex + 1} / {totalVersions}
                </span>
              </div>
              <div style={styles.versionInfoRow}>
                <span style={styles.versionInfoLabel}>Date:</span>
                <span style={styles.versionInfoValue}>
                  {formatDate(currentEntry.timestamp)} {formatTime(currentEntry.timestamp)}
                </span>
              </div>
              <div style={styles.versionInfoRow}>
                <span style={styles.versionInfoLabel}>Client:</span>
                <span style={styles.versionInfoValue}>
                  {currentEntry.clientId}
                </span>
              </div>
            </div>
          )}

          <div style={styles.timelineList}>
            {timeline.map((entry, index) => (
              <div
                key={entry._id}
                style={{
                  ...styles.timelineItem,
                  backgroundColor: index === currentIndex ? '#37373d' : 'transparent',
                  borderLeft: index === currentIndex ? '3px solid #0e639c' : '3px solid transparent',
                }}
                onClick={() => onSeek(index)}
              >
                <div style={styles.timelineItemDot}>
                  <div style={{
                    ...styles.dot,
                    backgroundColor: index === currentIndex ? '#0e639c' : '#858585',
                  }} />
                </div>
                <div style={styles.timelineItemContent}>
                  <span style={styles.timelineItemTime}>{formatTime(entry.timestamp)}</span>
                  <span style={styles.timelineItemMeta}>v{index + 1} · {entry.clientId}</span>
                </div>
              </div>
            ))}
          </div>

          {isPreviewMode && (
            <div style={styles.previewActions}>
              <button style={styles.rollbackButtonLarge} onClick={onRollback}>
                ⏪ Rollback to Version {currentIndex + 1}
              </button>
              <button style={styles.exitButtonLarge} onClick={onExitPreview}>
                Return to Latest
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    borderTop: '1px solid #3e3e42',
    backgroundColor: '#252526',
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    padding: '8px 16px',
    gap: '12px',
  },
  toggleButton: {
    padding: '6px 12px',
    backgroundColor: '#37373d',
    color: '#cccccc',
    border: '1px solid #3e3e42',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '13px',
  },
  previewBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '6px 12px',
    backgroundColor: 'rgba(14, 99, 156, 0.2)',
    borderRadius: '4px',
    border: '1px solid #0e639c',
  },
  previewLabel: {
    fontSize: '13px',
    color: '#4fc3f7',
    fontWeight: 600,
  },
  rollbackButton: {
    padding: '4px 10px',
    backgroundColor: '#0e639c',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '12px',
  },
  exitButton: {
    padding: '4px 10px',
    backgroundColor: 'transparent',
    color: '#cccccc',
    border: '1px solid #3e3e42',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '12px',
  },
  currentVersion: {
    fontSize: '12px',
    color: '#858585',
  },
  versionCount: {
    fontSize: '12px',
    color: '#858585',
    marginLeft: 'auto',
  },
  expanded: {
    padding: '16px',
    borderTop: '1px solid #3e3e42',
  },
  sliderRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '12px',
  },
  sliderLabel: {
    fontSize: '12px',
    color: '#858585',
    minWidth: '40px',
  },
  slider: {
    flex: 1,
    accentColor: '#0e639c',
    height: '6px',
  },
  loadingIndicator: {
    textAlign: 'center',
    padding: '8px',
    fontSize: '13px',
    color: '#4fc3f7',
  },
  versionInfo: {
    padding: '12px',
    backgroundColor: '#1e1e1e',
    borderRadius: '6px',
    marginBottom: '12px',
  },
  versionInfoRow: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '4px 0',
  },
  versionInfoLabel: {
    fontSize: '13px',
    color: '#858585',
  },
  versionInfoValue: {
    fontSize: '13px',
    color: '#d4d4d4',
  },
  timelineList: {
    maxHeight: '200px',
    overflowY: 'auto',
    border: '1px solid #3e3e42',
    borderRadius: '4px',
  },
  timelineItem: {
    display: 'flex',
    alignItems: 'center',
    padding: '8px 12px',
    cursor: 'pointer',
    transition: 'background-color 0.15s',
  },
  timelineItemDot: {
    marginRight: '10px',
  },
  dot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
  },
  timelineItemContent: {
    display: 'flex',
    justifyContent: 'space-between',
    flex: 1,
  },
  timelineItemTime: {
    fontSize: '13px',
    color: '#d4d4d4',
  },
  timelineItemMeta: {
    fontSize: '12px',
    color: '#858585',
  },
  previewActions: {
    display: 'flex',
    gap: '12px',
    marginTop: '12px',
  },
  rollbackButtonLarge: {
    padding: '8px 16px',
    backgroundColor: '#0e639c',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
  },
  exitButtonLarge: {
    padding: '8px 16px',
    backgroundColor: 'transparent',
    color: '#cccccc',
    border: '1px solid #3e3e42',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
  },
};

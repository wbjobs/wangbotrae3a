import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import { useYjsDoc } from '../hooks/useYjsDoc.js';
import { useVersionHistory } from '../hooks/useVersionHistory.js';
import CodeEditor from '../components/CodeEditor.jsx';
import TimelineSlider from '../components/TimelineSlider.jsx';
import UserList from '../components/UserList.jsx';
import { deleteSnippet } from '../store/yjsStore.js';

export default function EditorPage() {
  const { docId } = useParams();
  const navigate = useNavigate();
  const [userId] = useState(() => {
    const stored = localStorage.getItem('userId');
    if (stored) return stored;
    const newId = uuidv4().slice(0, 8);
    localStorage.setItem('userId', newId);
    return newId;
  });

  const { ydoc, status, users, awareness, isDeleted } = useYjsDoc(docId, userId);
  const {
    timeline,
    currentVersionIndex,
    previewContent,
    isPreviewMode,
    loading: historyLoading,
    seekTo,
    exitPreview,
    rollback,
    refreshTimeline,
  } = useVersionHistory(docId);

  const isOnline = status === 'connected';

  useEffect(() => {
    if (ydoc && !isPreviewMode) {
      const interval = setInterval(refreshTimeline, 10000);
      return () => clearInterval(interval);
    }
  }, [ydoc, isPreviewMode, refreshTimeline]);

  const handleBack = () => {
    navigate('/');
  };

  const copyShareLink = () => {
    navigator.clipboard.writeText(window.location.href);
    alert('Share link copied to clipboard!');
  };

  const handleDelete = async () => {
    if (confirm('Are you sure you want to delete this snippet? This action will sync to all collaborators.')) {
      try {
        await deleteSnippet(docId);
        navigate('/');
      } catch (error) {
        console.error('Failed to delete snippet:', error);
      }
    }
  };

  const handleRollback = () => {
    rollback(ydoc);
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <button onClick={handleBack} style={styles.backButton}>
          ← Back
        </button>
        <div style={styles.titleSection}>
          <h1 style={styles.title}>Code Editor</h1>
          <span style={styles.docId}>Document: {docId?.slice(0, 8)}...</span>
        </div>
        <div style={styles.headerActions}>
          <button onClick={copyShareLink} style={styles.shareButton}>
            📤 Share
          </button>
          <button onClick={handleDelete} style={styles.deleteButton}>
            🗑️ Delete
          </button>
        </div>
      </div>
      {isDeleted ? (
        <div style={styles.deletedWarning}>
          <div style={styles.deletedWarningContent}>
            <h2>⚠️ This snippet has been deleted</h2>
            <p>This snippet was deleted by a collaborator. You cannot edit it anymore.</p>
            <button onClick={handleBack} style={styles.backFromDeletedButton}>
              ← Go Back
            </button>
          </div>
        </div>
      ) : (
        <>
          <div style={styles.editorContainer}>
            <div style={styles.editorWrapper}>
              {isPreviewMode ? (
                <PreviewEditor content={previewContent} />
              ) : (
                ydoc && awareness ? (
                  <CodeEditor ydoc={ydoc} awareness={awareness} readonly={isDeleted} />
                ) : (
                  <div style={styles.loading}>Loading editor...</div>
                )
              )}
            </div>
            <UserList users={users} isOnline={isOnline} />
          </div>
          <TimelineSlider
            timeline={timeline}
            currentIndex={currentVersionIndex}
            onSeek={seekTo}
            onRollback={handleRollback}
            onExitPreview={exitPreview}
            isPreviewMode={isPreviewMode}
            loading={historyLoading}
          />
        </>
      )}
    </div>
  );
}

function PreviewEditor({ content }) {
  const editorRef = useRef(null);

  useEffect(() => {
    if (!editorRef.current) return;

    const pre = document.createElement('pre');
    pre.textContent = content || '(empty)';
    pre.style.cssText = `
      margin: 0;
      padding: 16px;
      font-family: "JetBrains Mono", "Fira Code", monospace;
      font-size: 14px;
      line-height: 1.5;
      white-space: pre-wrap;
      word-wrap: break-word;
      color: #d4d4d4;
      backgroundColor: #1e1e1e;
      height: 100%;
      overflow: auto;
    `;

    editorRef.current.innerHTML = '';
    editorRef.current.appendChild(pre);
  }, [content]);

  return (
    <div
      ref={editorRef}
      style={{
        height: '100%',
        width: '100%',
        backgroundColor: '#1e1e1e',
        opacity: 0.85,
        border: '2px dashed #0e639c',
      }}
    />
  );
}

const styles = {
  container: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#1e1e1e',
    color: '#d4d4d4',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 20px',
    backgroundColor: '#252526',
    borderBottom: '1px solid #3e3e42',
  },
  titleSection: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  },
  title: {
    margin: 0,
    fontSize: '18px',
    fontWeight: 600,
  },
  docId: {
    fontSize: '13px',
    color: '#858585',
  },
  backButton: {
    padding: '8px 16px',
    backgroundColor: '#0e639c',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
  },
  shareButton: {
    padding: '8px 16px',
    backgroundColor: '#0e639c',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
  },
  deleteButton: {
    padding: '8px 16px',
    backgroundColor: '#c62828',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
  },
  headerActions: {
    display: 'flex',
    gap: '12px',
  },
  deletedWarning: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(198, 40, 40, 0.1)',
  },
  deletedWarningContent: {
    textAlign: 'center',
    padding: '40px',
    backgroundColor: '#2d2d2d',
    borderRadius: '8px',
    border: '1px solid #c62828',
  },
  backFromDeletedButton: {
    marginTop: '20px',
    padding: '10px 24px',
    backgroundColor: '#0e639c',
    color: 'white',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
  },
  editorContainer: {
    flex: 1,
    display: 'flex',
    overflow: 'hidden',
  },
  editorWrapper: {
    flex: 1,
    overflow: 'hidden',
  },
  loading: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    fontSize: '16px',
    color: '#858585',
  },
};

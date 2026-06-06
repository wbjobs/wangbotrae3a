import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { generateDocId, getAllLocalSnippets, getRemoteSnippets, deleteSnippet, getSnippetIndex } from '../store/yjsStore.js';

export default function HomePage() {
  const navigate = useNavigate();
  const [localSnippets, setLocalSnippets] = useState([]);
  const [remoteSnippets, setRemoteSnippets] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSnippets();
    setupIndexListener();
  }, []);

  const setupIndexListener = async () => {
    try {
      const index = await getSnippetIndex();
      const snippetsArray = index.doc.getArray('snippets');
      const observer = () => {
        loadSnippets();
      };
      snippetsArray.observe(observer);
      return () => {
        snippetsArray.unobserve(observer);
      };
    } catch (e) {
      console.warn('Failed to setup index listener:', e);
    }
  };

  const loadSnippets = async () => {
    setLoading(true);
    try {
      const [local, remote] = await Promise.all([
        getAllLocalSnippets(),
        getRemoteSnippets(),
      ]);
      setLocalSnippets(local);
      setRemoteSnippets(remote);
    } catch (error) {
      console.error('Failed to load snippets:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (e, docId) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to delete this snippet? This action will sync to all collaborators.')) {
      try {
        await deleteSnippet(docId);
        loadSnippets();
      } catch (error) {
        console.error('Failed to delete snippet:', error);
      }
    }
  };

  const createNewSnippet = () => {
    const newDocId = generateDocId();
    navigate(`/editor/${newDocId}`);
  };

  const openSnippet = (docId) => {
    navigate(`/editor/${docId}`);
  };

  const allSnippets = [
    ...localSnippets.map(s => ({ ...s, source: 'local' })),
    ...remoteSnippets.map(s => ({ ...s, source: 'remote' })),
  ];

  const uniqueSnippets = allSnippets.reduce((acc, curr) => {
    if (!acc.find(s => s.docId === curr.docId)) {
      acc.push(curr);
    }
    return acc;
  }, []);

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <h1 style={styles.title}>📝 Collaborative Code Editor</h1>
        <p style={styles.subtitle}>Real-time collaborative editing with offline support</p>
      </div>

      <div style={styles.createSection}>
        <button onClick={createNewSnippet} style={styles.createButton}>
          + Create New Snippet
        </button>
      </div>

      <div style={styles.snippetsSection}>
        <h2 style={styles.sectionTitle}>Your Snippets</h2>
        
        {loading ? (
          <div style={styles.loading}>Loading snippets...</div>
        ) : uniqueSnippets.length === 0 ? (
          <div style={styles.emptyState}>
            <p>No snippets yet. Create your first one!</p>
          </div>
        ) : (
          <div style={styles.snippetGrid}>
            {uniqueSnippets.map((snippet) => (
              <div 
                key={snippet.docId} 
                style={styles.snippetCard}
                onClick={() => openSnippet(snippet.docId)}
              >
                <div style={styles.snippetHeader}>
                  <span style={styles.snippetId}>
                    {snippet.docId.slice(0, 8)}...
                  </span>
                  <div style={styles.snippetActions}>
                    <span style={{
                      ...styles.sourceBadge,
                      backgroundColor: snippet.source === 'local' ? '#ff9800' : '#4caf50',
                    }}>
                      {snippet.source === 'local' ? 'Local' : 'Remote'}
                    </span>
                    <button
                      onClick={(e) => handleDelete(e, snippet.docId)}
                      style={styles.deleteButton}
                      title="Delete snippet"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
                <div style={styles.snippetMeta}>
                  {snippet.createdAt && (
                    <span style={styles.metaText}>
                      Created: {new Date(snippet.createdAt).toLocaleDateString()}
                    </span>
                  )}
                  {snippet.updatedAt && (
                    <span style={styles.metaText}>
                      Updated: {new Date(snippet.updatedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={styles.featuresSection}>
        <h3 style={styles.featuresTitle}>Features</h3>
        <div style={styles.featureGrid}>
          <div style={styles.featureCard}>
            <span style={styles.featureIcon}>💾</span>
            <h4>Offline First</h4>
            <p>Data saved locally to IndexedDB</p>
          </div>
          <div style={styles.featureCard}>
            <span style={styles.featureIcon}>🔄</span>
            <h4>Real-time Sync</h4>
            <p>WebSocket sync with automatic reconnection</p>
          </div>
          <div style={styles.featureCard}>
            <span style={styles.featureIcon}>👥</span>
            <h4>Multi-user</h4>
            <p>Collaborative editing with cursor sync</p>
          </div>
          <div style={styles.featureCard}>
            <span style={styles.featureIcon}>⚡</span>
            <h4>CRDT Powered</h4>
            <p>Yjs ensures conflict-free merging</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: '#1e1e1e',
    color: '#d4d4d4',
    padding: '40px 20px',
  },
  header: {
    textAlign: 'center',
    marginBottom: '40px',
  },
  title: {
    fontSize: '36px',
    marginBottom: '12px',
    color: '#ffffff',
  },
  subtitle: {
    fontSize: '16px',
    color: '#858585',
  },
  createSection: {
    display: 'flex',
    justifyContent: 'center',
    marginBottom: '40px',
  },
  createButton: {
    padding: '14px 32px',
    fontSize: '16px',
    backgroundColor: '#0e639c',
    color: 'white',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontWeight: 600,
    transition: 'background-color 0.2s',
  },
  snippetsSection: {
    maxWidth: '1000px',
    margin: '0 auto 60px',
  },
  sectionTitle: {
    fontSize: '24px',
    marginBottom: '20px',
    color: '#ffffff',
  },
  loading: {
    textAlign: 'center',
    padding: '40px',
    color: '#858585',
  },
  emptyState: {
    textAlign: 'center',
    padding: '60px 20px',
    backgroundColor: '#252526',
    borderRadius: '8px',
    color: '#858585',
  },
  snippetGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: '16px',
  },
  snippetCard: {
    padding: '20px',
    backgroundColor: '#252526',
    borderRadius: '8px',
    cursor: 'pointer',
    border: '1px solid #3e3e42',
    transition: 'border-color 0.2s, transform 0.2s',
  },
  snippetHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '12px',
  },
  snippetActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  snippetId: {
    fontFamily: 'monospace',
    fontSize: '14px',
    color: '#569cd6',
  },
  sourceBadge: {
    padding: '4px 10px',
    borderRadius: '12px',
    fontSize: '12px',
    color: 'white',
  },
  deleteButton: {
    padding: '4px 8px',
    backgroundColor: 'transparent',
    border: 'none',
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '14px',
    opacity: 0.7,
  },
  snippetMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  metaText: {
    fontSize: '12px',
    color: '#858585',
  },
  featuresSection: {
    maxWidth: '1000px',
    margin: '0 auto',
  },
  featuresTitle: {
    fontSize: '20px',
    marginBottom: '20px',
    color: '#ffffff',
    textAlign: 'center',
  },
  featureGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '20px',
  },
  featureCard: {
    padding: '24px',
    backgroundColor: '#252526',
    borderRadius: '8px',
    textAlign: 'center',
    border: '1px solid #3e3e42',
  },
  featureIcon: {
    fontSize: '32px',
    display: 'block',
    marginBottom: '12px',
  },
};

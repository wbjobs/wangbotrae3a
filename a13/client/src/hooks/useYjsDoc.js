import { useState, useEffect, useRef } from 'react';
import {
  getOrCreateDoc,
  setupIndexedDBPersistence,
  setupWebSocketProvider,
  cleanupDoc,
} from '../store/yjsStore.js';

export function useYjsDoc(docId, userId) {
  const [ydoc, setYdoc] = useState(null);
  const [status, setStatus] = useState('offline');
  const [users, setUsers] = useState([]);
  const [isDeleted, setIsDeleted] = useState(false);
  const awarenessRef = useRef(null);

  useEffect(() => {
    if (!docId) return;

    const doc = getOrCreateDoc(docId);
    setYdoc(doc);

    const meta = doc.getMap('meta');
    const checkDeleted = () => {
      setIsDeleted(meta.get('deleted') === true);
    };
    checkDeleted();
    meta.observe(checkDeleted);

    setupIndexedDBPersistence(docId, doc);

    const provider = setupWebSocketProvider(docId, doc, (newStatus) => {
      setStatus(newStatus);
    });

    const awareness = provider.awareness;
    awarenessRef.current = awareness;

    awareness.setLocalStateField('user', {
      id: userId,
      color: getRandomColor(),
    });

    const updateUsers = () => {
      const states = Array.from(awareness.getStates().entries())
        .filter(([_, state]) => state.user)
        .map(([clientId, state]) => ({
          clientId,
          ...state.user,
        }));
      setUsers(states);
    };

    awareness.on('change', updateUsers);
    updateUsers();

    return () => {
      awareness.off('change', updateUsers);
      meta.unobserve(checkDeleted);
      cleanupDoc(docId);
    };
  }, [docId, userId]);

  return { ydoc, status, users, awareness: awarenessRef.current, isDeleted };
}

function getRandomColor() {
  const colors = [
    '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
    '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F',
    '#BB8FCE', '#85C1E9',
  ];
  return colors[Math.floor(Math.random() * colors.length)];
}

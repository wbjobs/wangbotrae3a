import { useState, useEffect, useCallback, useRef } from 'react';

export function useVersionHistory(docId) {
  const [timeline, setTimeline] = useState([]);
  const [currentVersionIndex, setCurrentVersionIndex] = useState(-1);
  const [previewContent, setPreviewContent] = useState(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const contentCache = useRef(new Map());
  const timelineRef = useRef([]);

  useEffect(() => {
    if (!docId) return;
    loadTimeline();
  }, [docId]);

  const loadTimeline = useCallback(async () => {
    try {
      const response = await fetch(`/api/snippets/${docId}/timeline`);
      if (!response.ok) throw new Error('Failed to load timeline');
      const data = await response.json();
      timelineRef.current = data;
      setTimeline(data);
      setCurrentVersionIndex(data.length - 1);
    } catch (error) {
      console.error('Failed to load timeline:', error);
    }
  }, [docId]);

  const getVersionAt = useCallback(async (index) => {
    const currentTimeline = timelineRef.current;
    if (index < 0 || index >= currentTimeline.length) return null;

    const timestamp = currentTimeline[index].timestamp;

    if (contentCache.current.has(timestamp)) {
      return contentCache.current.get(timestamp);
    }

    setLoading(true);
    try {
      const response = await fetch(
        `/api/snippets/${docId}/version?at=${encodeURIComponent(timestamp)}`
      );
      if (!response.ok) throw new Error('Failed to fetch version');
      const data = await response.json();
      contentCache.current.set(timestamp, data.content);
      setLoading(false);
      return data.content;
    } catch (error) {
      console.error('Failed to fetch version:', error);
      setLoading(false);
      return null;
    }
  }, [docId]);

  const seekTo = useCallback(async (index) => {
    setCurrentVersionIndex(index);
    const content = await getVersionAt(index);
    if (content !== null) {
      setPreviewContent(content);
      setIsPreviewMode(true);
    }
  }, [getVersionAt]);

  const exitPreview = useCallback(() => {
    setIsPreviewMode(false);
    setPreviewContent(null);
    setCurrentVersionIndex(timelineRef.current.length - 1);
  }, []);

  const rollback = useCallback(async (ydoc) => {
    if (!ydoc || currentVersionIndex < 0) return;

    const content = await getVersionAt(currentVersionIndex);
    if (content === null) return;

    const ytext = ydoc.getText('content');
    ydoc.transact(() => {
      ytext.delete(0, ytext.length);
      ytext.insert(0, content);
    });

    setIsPreviewMode(false);
    setPreviewContent(null);
    contentCache.current.clear();
    await loadTimeline();
  }, [currentVersionIndex, getVersionAt, loadTimeline]);

  return {
    timeline,
    currentVersionIndex,
    previewContent,
    isPreviewMode,
    loading,
    seekTo,
    exitPreview,
    rollback,
    refreshTimeline: loadTimeline,
  };
}

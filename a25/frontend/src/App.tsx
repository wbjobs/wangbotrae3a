import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BIMScene } from './components/BIMScene';
import { ComponentPanel } from './components/ComponentPanel';
import { SyncManager, SyncStatus } from './core/SyncManager';
import { SceneGraph } from './types/bim';

const App: React.FC = () => {
  const [sceneGraph, setSceneGraph] = useState<SceneGraph | null>(null);
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [userName] = useState('User-' + Math.floor(Math.random() * 1000));
  
  const userIdRef = useRef(`user-${Date.now()}`);
  const syncManagerRef = useRef<SyncManager | null>(null);

  useEffect(() => {
    const userId = userIdRef.current;
    const syncManager = new SyncManager(
      userId,
      'http://localhost:8080',
      'https://localhost:4242'
    );
    syncManagerRef.current = syncManager;

    const init = async () => {
      await syncManager.init('default-scene');

      syncManager.onStatusChange((status) => {
        setSyncStatus(status);
      });

      syncManager.onSceneChange((scene) => {
        setSceneGraph(scene);
      });

      const scene = await syncManager.joinSession(userName);
      if (scene) {
        setSceneGraph(scene);
      }

      setSyncStatus(syncManager.getStatus());
    };

    init();

    return () => {
      syncManager.disconnect();
    };
  }, [userName]);

  const handleComponentSelect = useCallback((id: string | null) => {
    setSelectedComponentId(id);
  }, []);

  const getConnectionColor = () => {
    if (!syncStatus) return 'bg-gray-500';
    if (!syncStatus.isOnline) return 'bg-red-500';
    if (syncStatus.connectionType === 'WebTransport') return 'bg-purple-500';
    return 'bg-green-500';
  };

  const getConnectionLabel = () => {
    if (!syncStatus) return 'Connecting...';
    if (!syncStatus.isOnline) return 'Offline Mode';
    return syncStatus.connectionType;
  };

  const handleManualSync = async () => {
    if (syncManagerRef.current) {
      await syncManagerRef.current.triggerSync();
    }
  };

  return (
    <div className="h-screen w-screen flex bg-gray-950">
      <ComponentPanel
        sceneGraph={sceneGraph}
        selectedComponentId={selectedComponentId}
        onSelectComponent={handleComponentSelect}
      />
      
      <div className="flex-1 relative">
        <div className="absolute top-4 left-4 z-10 bg-gray-900 bg-opacity-90 text-white px-4 py-3 rounded-lg shadow-lg min-w-64">
          <div className="flex items-center gap-3 mb-2">
            <div className={`w-3 h-3 rounded-full ${getConnectionColor()} ${syncStatus?.isSyncing ? 'animate-pulse' : ''}`} />
            <span className="text-sm font-medium">
              {getConnectionLabel()}
            </span>
            <span className="text-gray-400">|</span>
            <span className="text-sm">{userName}</span>
          </div>
          
          {syncStatus && (
            <div className="text-xs text-gray-400 space-y-1">
              <div className="flex justify-between">
                <span>Pending Operations:</span>
                <span className={syncStatus.pendingCount > 0 ? 'text-yellow-400' : 'text-green-400'}>
                  {syncStatus.pendingCount}
                </span>
              </div>
              
              {syncStatus.pendingCount > 0 && (
                <button
                  onClick={handleManualSync}
                  disabled={syncStatus.isSyncing}
                  className="w-full mt-2 px-3 py-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 disabled:cursor-not-allowed rounded text-xs font-medium transition-colors"
                >
                  {syncStatus.isSyncing ? 'Syncing...' : 'Sync Now'}
                </button>
              )}
              
              {syncStatus.lastSyncTime && (
                <div className="flex justify-between">
                  <span>Last Sync:</span>
                  <span>{new Date(syncStatus.lastSyncTime).toLocaleTimeString()}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {syncStatus && syncStatus.pendingCount > 0 && (
          <div className="absolute top-4 right-4 z-10 bg-yellow-600 text-white px-3 py-2 rounded-lg shadow-lg">
            <div className="text-sm font-medium flex items-center gap-2">
              <span className="text-lg">📝</span>
              <span>Draft Mode</span>
            </div>
            <div className="text-xs opacity-80">
              {syncStatus.pendingCount} changes waiting to sync
            </div>
          </div>
        )}

        <div className="absolute bottom-4 left-4 z-10 bg-gray-900 bg-opacity-90 text-white px-3 py-2 rounded-lg shadow-lg">
          <div className="text-xs space-y-1">
            <div className="text-gray-400 mb-1">LOD Legend:</div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-green-500"></span>
              <span>LOD 0 (High, {'<'}5m)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-blue-500"></span>
              <span>LOD 1 (5-20m)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-orange-500"></span>
              <span>LOD 2 (20-50m)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-red-500"></span>
              <span>LOD 3 (Low, {'>'}50m)</span>
            </div>
          </div>
        </div>

        <div className="absolute bottom-4 right-4 z-10 bg-gray-900 bg-opacity-90 text-white px-3 py-2 rounded-lg shadow-lg">
          <div className="text-xs space-y-1">
            <div className="text-gray-400 mb-1">Controls:</div>
            <div>🖱️ Left Click: Select</div>
            <div>🖱️ Right Drag: Pan</div>
            <div>🖱️ Scroll: Zoom</div>
          </div>
        </div>

        <BIMScene
          sceneGraph={sceneGraph}
          onComponentSelect={handleComponentSelect}
          selectedComponentId={selectedComponentId}
        />
      </div>
    </div>
  );
};

export default App;

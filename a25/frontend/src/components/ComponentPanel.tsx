import React from 'react';
import { BIMComponent, SceneGraph } from '../types/bim';

interface ComponentPanelProps {
  sceneGraph: SceneGraph | null;
  selectedComponentId: string | null;
  onSelectComponent: (id: string | null) => void;
}

export const ComponentPanel: React.FC<ComponentPanelProps> = ({
  sceneGraph,
  selectedComponentId,
  onSelectComponent
}) => {
  if (!sceneGraph) {
    return (
      <div className="w-64 bg-gray-900 text-white p-4 h-full">
        <p className="text-gray-400">Loading scene...</p>
      </div>
    );
  }

  const components = Object.values(sceneGraph.nodes).filter(c => c.type !== 'root');
  const selectedComponent = selectedComponentId ? sceneGraph.nodes[selectedComponentId] : null;

  return (
    <div className="w-72 bg-gray-900 text-white h-full flex flex-col">
      <div className="p-4 border-b border-gray-700">
        <h2 className="text-lg font-bold mb-2">{sceneGraph.name}</h2>
        <p className="text-sm text-gray-400">
          {components.length} components • v{sceneGraph.version}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        <h3 className="text-sm font-semibold text-gray-400 mb-2 uppercase">Components</h3>
        <div className="space-y-1">
          {components.map(component => (
            <div
              key={component.id}
              className={`p-2 rounded cursor-pointer transition-colors ${
                selectedComponentId === component.id
                  ? 'bg-blue-600 text-white'
                  : 'hover:bg-gray-800 text-gray-300'
              }`}
              onClick={() => onSelectComponent(component.id)}
            >
              <div className="text-sm font-medium truncate">{component.name}</div>
              <div className="text-xs opacity-60">{component.type}</div>
            </div>
          ))}
        </div>
      </div>

      {selectedComponent && (
        <div className="border-t border-gray-700 p-4">
          <h3 className="text-sm font-semibold text-gray-400 mb-2 uppercase">Properties</h3>
          <div className="space-y-2 text-sm">
            <div>
              <span className="text-gray-400">ID:</span>{' '}
              <span className="font-mono text-xs">{selectedComponent.id}</span>
            </div>
            <div>
              <span className="text-gray-400">Name:</span> {selectedComponent.name}
            </div>
            <div>
              <span className="text-gray-400">Type:</span> {selectedComponent.type}
            </div>
            <div>
              <span className="text-gray-400">Position:</span>{' '}
              {selectedComponent.transform.position.map(p => p.toFixed(1)).join(', ')}
            </div>
            <div>
              <span className="text-gray-400">Scale:</span>{' '}
              {selectedComponent.transform.scale.map(s => s.toFixed(1)).join(', ')}
            </div>
            <div>
              <span className="text-gray-400">Visible:</span>{' '}
              {selectedComponent.visible ? 'Yes' : 'No'}
            </div>
            <div>
              <span className="text-gray-400">Version:</span> {selectedComponent.version}
            </div>

            {Object.keys(selectedComponent.properties).length > 0 && (
              <div className="mt-4 pt-4 border-t border-gray-700">
                <h4 className="text-xs font-semibold text-gray-400 mb-2">Custom Properties</h4>
                {Object.entries(selectedComponent.properties).map(([key, value]) => (
                  <div key={key} className="flex justify-between">
                    <span className="text-gray-400">{key}:</span>
                    <span>{value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ComponentPanel;

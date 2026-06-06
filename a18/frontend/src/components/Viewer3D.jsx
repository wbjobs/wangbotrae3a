import React, { useState, Suspense, useMemo, useEffect } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import {
  OrbitControls,
  Environment,
  ContactShadows,
  Sphere,
  MeshReflectorMaterial,
  useTexture,
  Html
} from '@react-three/drei';
import * as THREE from 'three';
import {
  Eye,
  Download,
  Layers,
  RotateCcw,
  Play,
  AlertCircle
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store.js';

function MaterialSphere({ textures, autoRotate = true }) {
  const meshRef = React.useRef();

  const baseColorMap = useTexture(textures?.base_color || '/placeholder.png');
  const normalMap = useTexture(textures?.normal || '/placeholder.png');
  const roughnessMap = useTexture(textures?.roughness || '/placeholder.png');
  const metallicMap = useTexture(textures?.metallic || '/placeholder.png');

  useFrame((state, delta) => {
    if (meshRef.current && autoRotate) {
      meshRef.current.rotation.y += delta * 0.2;
    }
  });

  return (
    <Sphere ref={meshRef} args={[1, 128, 128]} position={[0, 0, 0]}>
      <meshStandardMaterial
        map={baseColorMap}
        normalMap={normalMap}
        roughnessMap={roughnessMap}
        metalnessMap={metallicMap}
        roughness={1}
        metalness={1}
        envMapIntensity={1}
      />
    </Sphere>
  );
}

function FallbackLoader() {
  return (
    <Html center>
      <div className="flex flex-col items-center gap-3">
        <div className="w-12 h-12 border-4 border-slate-600 border-t-primary-500 rounded-full animate-spin" />
        <p className="text-slate-400 text-sm">加载3D场景中...</p>
      </div>
    </Html>
  );
}

function Viewer3D() {
  const navigate = useNavigate();
  const { taskId, taskStatus, results, comparisonData, fetchResults } = useAppStore();

  const [viewMode, setViewMode] = useState('sphere');
  const [autoRotate, setAutoRotate] = useState(true);
  const [activeChannel, setActiveChannel] = useState('all');

  useEffect(() => {
    if (taskId && taskStatus === 'completed' && !results) {
      fetchResults(taskId);
    }
  }, [taskId, taskStatus, results, fetchResults]);

  const textures = useMemo(() => {
    if (!results?.textures) return null;

    const API_BASE = '/api';
    return {
      base_color: API_BASE + results.textures.base_color,
      normal: API_BASE + results.textures.normal,
      roughness: API_BASE + results.textures.roughness,
      metallic: API_BASE + results.textures.metallic,
      specular: API_BASE + results.textures.specular,
      clearcoat: API_BASE + results.textures.clearcoat
    };
  }, [results]);

  const channelOptions = [
    { id: 'all', label: '合成', color: 'text-white' },
    { id: 'base_color', label: '基础颜色', color: 'text-red-400' },
    { id: 'roughness', label: '粗糙度', color: 'text-yellow-400' },
    { id: 'metallic', label: '金属度', color: 'text-blue-400' },
    { id: 'normal', label: '法线', color: 'text-green-400' }
  ];

  if (!taskId) {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-12 text-center">
        <AlertCircle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
        <h3 className="text-xl font-semibold text-slate-200 mb-2">暂无任务</h3>
        <p className="text-slate-400 mb-6">请先上传图片并启动材质估计任务</p>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-2.5 bg-primary-600 hover:bg-primary-500 text-white rounded-lg font-medium transition-colors"
        >
          开始新任务
        </button>
      </div>
    );
  }

  if (taskStatus !== 'completed') {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-12 text-center">
        <div className="w-16 h-16 border-4 border-slate-600 border-t-primary-500 rounded-full animate-spin mx-auto mb-4" />
        <h3 className="text-xl font-semibold text-slate-200 mb-2">
          {taskStatus === 'processing' ? '优化进行中...' : '任务准备中...'}
        </h3>
        <p className="text-slate-400">请等待任务完成后查看3D预览</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-3">
          <div className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
              <div className="flex items-center gap-2">
                <Eye className="w-5 h-5 text-primary-400" />
                <h3 className="font-semibold text-slate-200">3D 材质预览</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setAutoRotate(!autoRotate)}
                  className={`p-2 rounded-lg transition-colors ${
                    autoRotate ? 'bg-primary-500/20 text-primary-400' : 'bg-slate-700 text-slate-400'
                  }`}
                  title={autoRotate ? '停止自动旋转' : '开始自动旋转'}
                >
                  <Play className={`w-4 h-4 ${autoRotate ? '' : 'opacity-50'}`} />
                </button>
                <button
                  onClick={() => setViewMode(viewMode === 'sphere' ? 'plane' : 'sphere')}
                  className="p-2 bg-slate-700 hover:bg-slate-600 rounded-lg transition-colors"
                  title="切换视图"
                >
                  <Layers className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="h-[500px] bg-gradient-to-b from-slate-900 to-slate-950">
              <Canvas
                camera={{ position: [0, 0, 3], fov: 45 }}
                gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
              >
                <Suspense fallback={<FallbackLoader />}>
                  <ambientLight intensity={0.2} />
                  <directionalLight position={[5, 5, 5]} intensity={1} castShadow />
                  <directionalLight position={[-5, 3, -5]} intensity={0.5} />
                  <pointLight position={[0, 5, 0]} intensity={0.5} />

                  {textures && (
                    <MaterialSphere textures={textures} autoRotate={autoRotate} />
                  )}

                  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.2, 0]} receiveShadow>
                    <planeGeometry args={[10, 10]} />
                    <MeshReflectorMaterial
                      blur={[300, 100]}
                      resolution={1024}
                      mixBlur={1}
                      mixStrength={40}
                      roughness={1}
                      depthScale={1.2}
                      minDepthThreshold={0.4}
                      maxDepthThreshold={1.4}
                      color="#1e293b"
                      metalness={0.5}
                      mirror={0}
                    />
                  </mesh>

                  <Environment preset="city" />
                  <ContactShadows
                    position={[0, -1, 0]}
                    opacity={0.5}
                    scale={10}
                    blur={2}
                    far={4}
                  />
                  <OrbitControls
                    enablePan={true}
                    enableZoom={true}
                    enableRotate={true}
                    minDistance={1.5}
                    maxDistance={10}
                  />
                </Suspense>
              </Canvas>
            </div>

            <div className="px-4 py-3 border-t border-slate-700">
              <div className="flex items-center gap-1">
                <span className="text-sm text-slate-400 mr-2">通道:</span>
                {channelOptions.map(channel => (
                  <button
                    key={channel.id}
                    onClick={() => setActiveChannel(channel.id)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                      activeChannel === channel.id
                        ? 'bg-primary-500/20 text-primary-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {channel.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
            <h4 className="font-semibold text-slate-200 mb-3 flex items-center gap-2">
              <Download className="w-4 h-4 text-green-400" />
              导出材质
            </h4>
            <div className="space-y-2">
              {results?.materials && Object.entries(results.materials).map(([format, url]) => (
                <a
                  key={format}
                  href={'/api' + url}
                  download
                  className="flex items-center justify-between p-3 bg-slate-700/50 hover:bg-slate-700 rounded-lg transition-colors"
                >
                  <span className="text-sm text-slate-300 uppercase">{format}</span>
                  <Download className="w-4 h-4 text-slate-400" />
                </a>
              ))}
            </div>
          </div>

          {results?.textures && (
            <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
              <h4 className="font-semibold text-slate-200 mb-3">材质贴图</h4>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(results.textures).slice(0, 6).map(([name, url]) => (
                  <div key={name} className="relative group">
                    <div className="aspect-square rounded-lg overflow-hidden bg-slate-700">
                      <img
                        src={'/api' + url}
                        alt={name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 p-1.5 bg-gradient-to-t from-black/80 to-transparent">
                      <span className="text-xs font-medium text-white">{name}</span>
                    </div>
                    <a
                      href={'/api' + url}
                      download
                      className="absolute top-1 right-1 p-1.5 bg-black/60 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Download className="w-3 h-3 text-white" />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}

          {results?.final_loss !== undefined && (
            <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
              <h4 className="font-semibold text-slate-200 mb-3">优化结果</h4>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-400">最终 Loss</span>
                  <span className="font-mono text-slate-200">{results.final_loss.toFixed(6)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">迭代次数</span>
                  <span className="font-mono text-slate-200">{results.iterations}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">任务ID</span>
                  <span className="font-mono text-primary-400 text-xs">{taskId.slice(0, 12)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {results?.loss_history && results.loss_history.length > 0 && (
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-6">
          <h3 className="font-semibold text-slate-200 mb-4 flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-primary-400" />
            Loss 曲线
          </h3>
          <div className="h-48 bg-slate-900 rounded-lg p-4">
            <svg
              viewBox={`0 0 1000 200`}
              className="w-full h-full"
              preserveAspectRatio="none"
            >
              {(() => {
                const history = results.loss_history;
                const minLoss = Math.min(...history);
                const maxLoss = Math.max(...history);
                const range = maxLoss - minLoss || 1;

                const points = history.map((loss, i) => {
                  const x = (i / (history.length - 1)) * 1000;
                  const y = 200 - ((loss - minLoss) / range) * 180 - 10;
                  return `${x},${y}`;
                }).join(' ');

                return (
                  <>
                    <polyline
                      fill="none"
                      stroke="#0ea5e9"
                      strokeWidth="2"
                      points={points}
                    />
                    <polyline
                      fill="url(#gradient)"
                      stroke="none"
                      points={`0,200 ${points} 1000,200`}
                    />
                    <defs>
                      <linearGradient id="gradient" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.3" />
                        <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                  </>
                );
              })()}
            </svg>
          </div>
          <div className="flex justify-between text-xs text-slate-500 mt-2">
            <span>Iteration 0</span>
            <span>Iteration {results.loss_history.length}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default Viewer3D;

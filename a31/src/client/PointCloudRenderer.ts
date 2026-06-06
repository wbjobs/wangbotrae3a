import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PointCloudFrame, POINT_STRIDE } from './types';

export interface RendererConfig {
  containerId: string;
  backgroundColor: number;
  pointSize: number;
  autoRotate: boolean;
  showAxes: boolean;
}

export class PointCloudRenderer {
  private config: RendererConfig;
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private pointCloud: THREE.Points | null = null;
  private pointGeometry: THREE.BufferGeometry | null = null;
  private pointMaterial: THREE.PointsMaterial | null = null;
  private positionAttribute: THREE.BufferAttribute | null = null;
  private colorAttribute: THREE.BufferAttribute | null = null;
  private animationId: number | null = null;
  private frameIndex: number = 0;
  private bbox: { min: THREE.Vector3; max: THREE.Vector3 } | null = null;
  private isInitialized: boolean = false;
  private frameQueue: PointCloudFrame[] = [];
  private maxQueueSize: number = 2;

  constructor(config: Partial<RendererConfig> = {}) {
    this.config = {
      containerId: 'canvas-container',
      backgroundColor: 0x000000,
      pointSize: 0.01,
      autoRotate: false,
      showAxes: true,
      ...config,
    };

    const container = document.getElementById(this.config.containerId);
    if (!container) {
      throw new Error(`Container element #${this.config.containerId} not found`);
    }
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.config.backgroundColor);

    this.camera = new THREE.PerspectiveCamera(
      75,
      container.clientWidth / container.clientHeight,
      0.001,
      1000
    );
    this.camera.position.set(2, 2, 2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setClearColor(this.config.backgroundColor, 1);

    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.autoRotate = this.config.autoRotate;
    this.controls.autoRotateSpeed = 0.5;

    if (this.config.showAxes) {
      const axesHelper = new THREE.AxesHelper(1);
      this.scene.add(axesHelper);
    }

    this.setupLights();
    this.setupResizeHandler();
    this.initPointCloud();

    this.isInitialized = true;
    this.startAnimation();
  }

  private setupLights(): void {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    this.scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(5, 10, 7.5);
    this.scene.add(directionalLight);
  }

  private setupResizeHandler(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    });
  }

  private initPointCloud(): void {
    this.pointGeometry = new THREE.BufferGeometry();
    
    const maxPoints = 200000;
    const positions = new Float32Array(maxPoints * 3);
    const colors = new Float32Array(maxPoints * 3);
    
    this.positionAttribute = new THREE.BufferAttribute(positions, 3);
    this.colorAttribute = new THREE.BufferAttribute(colors, 3);
    
    this.pointGeometry.setAttribute('position', this.positionAttribute);
    this.pointGeometry.setAttribute('color', this.colorAttribute);
    this.pointGeometry.setDrawRange(0, 0);

    this.pointMaterial = new THREE.PointsMaterial({
      size: this.config.pointSize,
      vertexColors: true,
      sizeAttenuation: true,
      transparent: true,
      opacity: 1.0,
    });

    this.pointCloud = new THREE.Points(this.pointGeometry, this.pointMaterial);
    this.scene.add(this.pointCloud);
  }

  public updateFrame(frame: PointCloudFrame): void {
    if (!this.isInitialized || !this.pointGeometry || !this.pointCloud) {
      this.frameQueue.push(frame);
      if (this.frameQueue.length > this.maxQueueSize) {
        this.frameQueue.shift();
      }
      return;
    }

    if (this.frameQueue.length > 0) {
      this.frameQueue.push(frame);
      frame = this.frameQueue.shift()!;
    }

    this.frameIndex = frame.frameIndex;

    const pointCount = Math.min(frame.pointCount, 200000);
    
    if (this.positionAttribute && this.colorAttribute) {
      const positions = this.positionAttribute.array as Float32Array;
      const colors = this.colorAttribute.array as Float32Array;
      
      for (let i = 0; i < pointCount; i++) {
        const inBase = i * POINT_STRIDE;
        const posBase = i * 3;
        const colorBase = i * 3;
        
        positions[posBase]     = frame.data[inBase];
        positions[posBase + 1] = frame.data[inBase + 1];
        positions[posBase + 2] = frame.data[inBase + 2];
        
        colors[colorBase]     = frame.data[inBase + 3];
        colors[colorBase + 1] = frame.data[inBase + 4];
        colors[colorBase + 2] = frame.data[inBase + 5];
      }
      
      this.positionAttribute.needsUpdate = true;
      this.colorAttribute.needsUpdate = true;
      this.pointGeometry.setDrawRange(0, pointCount);
      
      this.pointGeometry.computeBoundingBox();
      this.pointGeometry.computeBoundingSphere();
    }
  }

  public updateBoundingBox(min: number[], max: number[]): void {
    this.bbox = {
      min: new THREE.Vector3(min[0], min[1], min[2]),
      max: new THREE.Vector3(max[0], max[1], max[2]),
    };
  }

  public fitCameraToPointCloud(): void {
    if (!this.bbox) return;

    const center = new THREE.Vector3();
    center.addVectors(this.bbox.min, this.bbox.max);
    center.multiplyScalar(0.5);

    const size = new THREE.Vector3();
    size.subVectors(this.bbox.max, this.bbox.min);

    const maxDim = Math.max(size.x, size.y, size.z);
    const fov = this.camera.fov * (Math.PI / 180);
    let cameraZ = Math.abs(maxDim / 2 / Math.tan(fov / 2));
    cameraZ *= 1.5;

    this.camera.position.set(center.x + cameraZ, center.y + cameraZ, center.z + cameraZ);
    this.camera.lookAt(center);
    this.controls.target.copy(center);
    this.controls.update();
  }

  private startAnimation(): void {
    const animate = () => {
      this.animationId = requestAnimationFrame(animate);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    animate();
  }

  public setPointSize(size: number): void {
    if (this.pointMaterial) {
      this.pointMaterial.size = size;
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.controls.autoRotate = enabled;
    this.config.autoRotate = enabled;
  }

  public setBackgroundColor(color: number): void {
    this.config.backgroundColor = color;
    this.scene.background = new THREE.Color(color);
    this.renderer.setClearColor(color, 1);
  }

  public getFrameIndex(): number {
    return this.frameIndex;
  }

  public resetCamera(): void {
    if (this.bbox) {
      this.fitCameraToPointCloud();
    } else {
      this.camera.position.set(2, 2, 2);
      this.controls.target.set(0, 0, 0);
      this.controls.update();
    }
  }

  public dispose(): void {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }

    if (this.pointMaterial) {
      this.pointMaterial.dispose();
    }

    if (this.pointGeometry) {
      this.pointGeometry.dispose();
    }

    this.renderer.dispose();
    
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }

    this.isInitialized = false;
  }
}

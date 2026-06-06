import type { CameraParams, CameraMode } from '@/store/fluidStore';

function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
  return m;
}

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      out[j * 4 + i] =
        a[i] * b[j * 4] +
        a[4 + i] * b[j * 4 + 1] +
        a[8 + i] * b[j * 4 + 2] +
        a[12 + i] * b[j * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1.0 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(eyeX: number, eyeY: number, eyeZ: number,
  centerX: number, centerY: number, centerZ: number,
  upX: number, upY: number, upZ: number): Float32Array {
  let fx = centerX - eyeX;
  let fy = centerY - eyeY;
  let fz = centerZ - eyeZ;
  let len = Math.sqrt(fx * fx + fy * fy + fz * fz);
  if (len > 0) { fx /= len; fy /= len; fz /= len; }

  let sx = fy * upZ - fz * upY;
  let sy = fz * upX - fx * upZ;
  let sz = fx * upY - fy * upX;
  len = Math.sqrt(sx * sx + sy * sy + sz * sz);
  if (len > 0) { sx /= len; sy /= len; sz /= len; }

  const ux = sy * fz - sz * fy;
  const uy = sz * fx - sx * fz;
  const uz = sx * fy - sy * fx;

  const out = new Float32Array(16);
  out[0] = sx;  out[4] = sy;  out[8] = sz;   out[12] = -(sx * eyeX + sy * eyeY + sz * eyeZ);
  out[1] = ux;  out[5] = uy;  out[9] = uz;   out[13] = -(ux * eyeX + uy * eyeY + uz * eyeZ);
  out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = (fx * eyeX + fy * eyeY + fz * eyeZ);
  out[3] = 0;   out[7] = 0;   out[11] = 0;   out[15] = 1;
  return out;
}

export class Camera {
  mode: CameraMode;
  fov: number;
  near: number;
  far: number;

  targetX = 0; targetY = 0; targetZ = 0;
  distance = 2.0;
  theta = Math.PI * 0.25;
  phi = Math.PI * 0.25;

  smoothTargetX = 0; smoothTargetY = 0; smoothTargetZ = 0;
  smoothDistance = 2.0;
  smoothTheta = Math.PI * 0.25;
  smoothPhi = Math.PI * 0.25;
  smoothFactor = 0.1;

  posX = 0; posY = 1; posZ = 2;
  yaw = -Math.PI * 0.5;
  pitch = -0.3;

  keysDown = new Set<string>();
  moveSpeed = 0.02;

  private viewMatrix = mat4Identity();
  private projMatrix = mat4Identity();
  private vpMatrix = mat4Identity();
  private dirty = true;

  constructor(params: CameraParams) {
    this.mode = params.mode;
    this.fov = params.fov;
    this.near = params.near;
    this.far = params.far;
  }

  update(): void {
    if (this.mode === 'orbit') {
      this.smoothTheta += (this.theta - this.smoothTheta) * this.smoothFactor;
      this.smoothPhi += (this.phi - this.smoothPhi) * this.smoothFactor;
      this.smoothDistance += (this.distance - this.smoothDistance) * this.smoothFactor;
      this.smoothTargetX += (this.targetX - this.smoothTargetX) * this.smoothFactor;
      this.smoothTargetY += (this.targetY - this.smoothTargetY) * this.smoothFactor;
      this.smoothTargetZ += (this.targetZ - this.smoothTargetZ) * this.smoothFactor;

      this.smoothPhi = Math.max(0.01, Math.min(Math.PI - 0.01, this.smoothPhi));
    } else {
      this.updateFirstPersonMovement();
    }
    this.dirty = true;
  }

  private updateFirstPersonMovement(): void {
    const speed = this.moveSpeed;
    const forwardX = -Math.sin(this.yaw) * Math.cos(this.pitch);
    const forwardY = Math.sin(this.pitch);
    const forwardZ = -Math.cos(this.yaw) * Math.cos(this.pitch);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    if (this.keysDown.has('w') || this.keysDown.has('KeyW')) {
      this.posX += forwardX * speed;
      this.posY += forwardY * speed;
      this.posZ += forwardZ * speed;
    }
    if (this.keysDown.has('s') || this.keysDown.has('KeyS')) {
      this.posX -= forwardX * speed;
      this.posY -= forwardY * speed;
      this.posZ -= forwardZ * speed;
    }
    if (this.keysDown.has('a') || this.keysDown.has('KeyA')) {
      this.posX -= rightX * speed;
      this.posZ -= rightZ * speed;
    }
    if (this.keysDown.has('d') || this.keysDown.has('KeyD')) {
      this.posX += rightX * speed;
      this.posZ += rightZ * speed;
    }
  }

  getEyePosition(): [number, number, number] {
    if (this.mode === 'orbit') {
      const eyeX = this.smoothTargetX + this.smoothDistance * Math.sin(this.smoothPhi) * Math.cos(this.smoothTheta);
      const eyeY = this.smoothTargetY + this.smoothDistance * Math.cos(this.smoothPhi);
      const eyeZ = this.smoothTargetZ + this.smoothDistance * Math.sin(this.smoothPhi) * Math.sin(this.smoothTheta);
      return [eyeX, eyeY, eyeZ];
    }
    return [this.posX, this.posY, this.posZ];
  }

  getViewMatrix(): Float32Array {
    if (this.dirty) {
      this.recompute();
    }
    return this.viewMatrix;
  }

  getProjectionMatrix(aspect: number): Float32Array {
    this.projMatrix = mat4Perspective(this.fov * Math.PI / 180, aspect, this.near, this.far);
    return this.projMatrix;
  }

  getViewProjectionMatrix(aspect: number): Float32Array {
    if (this.dirty) {
      this.recompute();
    }
    const proj = this.getProjectionMatrix(aspect);
    this.vpMatrix = mat4Multiply(proj, this.viewMatrix);
    return this.vpMatrix;
  }

  private recompute(): void {
    if (this.mode === 'orbit') {
      const [eyeX, eyeY, eyeZ] = this.getEyePosition();
      this.viewMatrix = mat4LookAt(
        eyeX, eyeY, eyeZ,
        this.smoothTargetX, this.smoothTargetY, this.smoothTargetZ,
        0, 1, 0
      );
    } else {
      const dirX = -Math.sin(this.yaw) * Math.cos(this.pitch);
      const dirY = Math.sin(this.pitch);
      const dirZ = -Math.cos(this.yaw) * Math.cos(this.pitch);
      this.viewMatrix = mat4LookAt(
        this.posX, this.posY, this.posZ,
        this.posX + dirX, this.posY + dirY, this.posZ + dirZ,
        0, 1, 0
      );
    }
    this.dirty = false;
  }

  handleMouseMove(dx: number, dy: number, buttons: number): void {
    if (this.mode === 'orbit') {
      if (buttons & 1) {
        this.theta -= dx * 0.005;
        this.phi -= dy * 0.005;
        this.phi = Math.max(0.01, Math.min(Math.PI - 0.01, this.phi));
      }
      if (buttons & 2) {
        const scale = this.smoothDistance * 0.002;
        const rightX = Math.cos(this.smoothTheta);
        const rightZ = Math.sin(this.smoothTheta);
        this.targetX -= (rightX * dx + rightZ * dy) * scale;
        this.targetY -= dy * scale * 0.5;
        this.targetZ -= (-rightZ * dx + rightX * dy) * scale;
      }
    } else {
      if (buttons & 1) {
        this.yaw -= dx * 0.003;
        this.pitch += dy * 0.003;
        this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
      }
    }
  }

  handleWheel(deltaY: number): void {
    if (this.mode === 'orbit') {
      this.distance *= 1 + deltaY * 0.001;
      this.distance = Math.max(0.1, Math.min(50, this.distance));
    }
  }

  handleKeyDown(key: string): void {
    this.keysDown.add(key);
  }

  handleKeyUp(key: string): void {
    this.keysDown.delete(key);
  }
}

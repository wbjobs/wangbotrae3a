const fs = require('fs');
const path = require('path');

const POINT_STRIDE = 6;
const POINT_SIZE = POINT_STRIDE * 4;

function generatePointCloudFrame(frameIndex, frameCount, pointCount) {
  const data = new Float32Array(pointCount * POINT_STRIDE);
  
  const t = frameIndex / frameCount;
  const rotationAngle = t * Math.PI * 4;
  const amplitude = 0.5;
  const frequency = 3;
  
  for (let i = 0; i < pointCount; i++) {
    const idx = i * POINT_STRIDE;
    
    const phi = Math.acos(-1 + (2 * i) / pointCount);
    const theta = Math.sqrt(pointCount * Math.PI) * phi;
    
    const baseX = Math.cos(theta) * Math.sin(phi);
    const baseY = Math.sin(theta) * Math.sin(phi);
    const baseZ = Math.cos(phi);
    
    const waveX = Math.sin(phi * frequency + rotationAngle) * amplitude * 0.1;
    const waveY = Math.cos(theta * frequency * 0.5 + rotationAngle) * amplitude * 0.1;
    const waveZ = Math.sin((phi + theta) * frequency * 0.3 + rotationAngle) * amplitude * 0.1;
    
    const rotationY = rotationAngle * 0.3;
    const cosY = Math.cos(rotationY);
    const sinY = Math.sin(rotationY);
    
    const rotatedX = baseX * cosY + baseZ * sinY;
    const rotatedZ = -baseX * sinY + baseZ * cosY;
    
    data[idx]     = rotatedX + waveX;
    data[idx + 1] = baseY + waveY;
    data[idx + 2] = rotatedZ + waveZ;
    
    const r = (0.5 + 0.5 * Math.sin(phi + rotationAngle));
    const g = (0.5 + 0.5 * Math.sin(theta + rotationAngle + Math.PI / 3));
    const b = (0.5 + 0.5 * Math.cos(phi + theta + rotationAngle + Math.PI / 2));
    
    data[idx + 3] = r;
    data[idx + 4] = g;
    data[idx + 5] = b;
  }
  
  return Buffer.from(data.buffer);
}

function generateSwirlingPointCloud(frameIndex, frameCount, pointCount) {
  const data = new Float32Array(pointCount * POINT_STRIDE);
  const t = frameIndex / frameCount;
  const globalRotation = t * Math.PI * 2;
  
  for (let i = 0; i < pointCount; i++) {
    const idx = i * POINT_STRIDE;
    
    const arm = i % 4;
    const armAngle = arm * (Math.PI / 2);
    const progress = Math.floor(i / 4) / (pointCount / 4);
    const distance = progress * 1.5;
    
    const spiralAngle = armAngle + progress * Math.PI * 4 + globalRotation;
    const swirlOffset = Math.sin(progress * Math.PI * 6 + t * Math.PI * 2) * 0.2;
    
    const baseX = Math.cos(spiralAngle) * distance + swirlOffset * Math.cos(armAngle);
    const baseY = (progress - 0.5) * 2 + Math.sin(progress * Math.PI * 3 + t * Math.PI * 2) * 0.3;
    const baseZ = Math.sin(spiralAngle) * distance + swirlOffset * Math.sin(armAngle);
    
    const rotationX = Math.sin(t * Math.PI * 0.5) * 0.3;
    const cosX = Math.cos(rotationX);
    const sinX = Math.sin(rotationX);
    
    const rotatedY = baseY * cosX - baseZ * sinX;
    const rotatedZ = baseY * sinX + baseZ * cosX;
    
    data[idx]     = baseX;
    data[idx + 1] = rotatedY;
    data[idx + 2] = rotatedZ;
    
    const hue = (arm / 4 + t) % 1;
    let r, g, b;
    const h = hue * 6;
    const f = h - Math.floor(h);
    const p = 0;
    const q = 1 - f;
    
    switch (Math.floor(h) % 6) {
      case 0: r = 1; g = f; b = p; break;
      case 1: r = q; g = 1; b = p; break;
      case 2: r = p; g = 1; b = f; break;
      case 3: r = p; g = q; b = 1; break;
      case 4: r = f; g = p; b = 1; break;
      case 5: r = 1; g = p; b = q; break;
      default: r = 1; g = 1; b = 1;
    }
    
    const brightness = 0.5 + 0.5 * (1 - progress);
    data[idx + 3] = r * brightness;
    data[idx + 4] = g * brightness;
    data[idx + 5] = b * brightness;
  }
  
  return Buffer.from(data.buffer);
}

function generateBouncingBalls(frameIndex, frameCount, pointCount) {
  const data = new Float32Array(pointCount * POINT_STRIDE);
  const t = frameIndex / frameCount;
  const balls = 8;
  const pointsPerBall = Math.floor(pointCount / balls);
  
  for (let ball = 0; ball < balls; ball++) {
    const ballPhase = (ball / balls) * Math.PI * 2;
    const ballColorHue = ball / balls;
    
    let r, g, b;
    const h = ballColorHue * 6;
    const f = h - Math.floor(h);
    switch (Math.floor(h) % 6) {
      case 0: r = 1; g = f; b = 0; break;
      case 1: r = 1 - f; g = 1; b = 0; break;
      case 2: r = 0; g = 1; b = f; break;
      case 3: r = 0; g = 1 - f; b = 1; break;
      case 4: r = f; g = 0; b = 1; break;
      case 5: r = 1; g = 0; b = 1 - f; break;
      default: r = 1; g = 1; b = 1;
    }
    
    const centerX = Math.cos(t * Math.PI * 2 + ballPhase) * 1.2;
    const centerY = Math.abs(Math.sin(t * Math.PI * 4 + ballPhase)) * 1.5 - 0.5;
    const centerZ = Math.sin(t * Math.PI * 2 + ballPhase) * 1.2;
    const ballRadius = 0.15 + 0.1 * Math.sin(t * Math.PI * 2 + ballPhase * 2);
    
    for (let p = 0; p < pointsPerBall; p++) {
      const globalIdx = (ball * pointsPerBall + p) * POINT_STRIDE;
      
      const phi = Math.acos(-1 + (2 * p) / pointsPerBall);
      const theta = Math.sqrt(pointsPerBall * Math.PI) * phi;
      
      const noise = (Math.random() - 0.5) * 0.02;
      
      data[globalIdx]     = centerX + ballRadius * Math.sin(phi) * Math.cos(theta) + noise;
      data[globalIdx + 1] = centerY + ballRadius * Math.sin(phi) * Math.sin(theta) + noise;
      data[globalIdx + 2] = centerZ + ballRadius * Math.cos(phi) + noise;
      
      const brightness = 0.7 + 0.3 * Math.sin(phi + theta);
      data[globalIdx + 3] = r * brightness;
      data[globalIdx + 4] = g * brightness;
      data[globalIdx + 5] = b * brightness;
    }
  }
  
  for (let i = balls * pointsPerBall * POINT_STRIDE; i < data.length; i += POINT_STRIDE) {
    data[i] = (Math.random() - 0.5) * 3;
    data[i + 1] = (Math.random() - 0.5) * 3;
    data[i + 2] = (Math.random() - 0.5) * 3;
    data[i + 3] = 0.2;
    data[i + 4] = 0.2;
    data[i + 5] = 0.3;
  }
  
  return Buffer.from(data.buffer);
}

function generateMorphingPointCloud(frameIndex, frameCount, pointCount) {
  const data = new Float32Array(pointCount * POINT_STRIDE);
  const t = frameIndex / frameCount;
  
  const morphPhase = (Math.sin(t * Math.PI * 2) + 1) / 2;
  
  for (let i = 0; i < pointCount; i++) {
    const idx = i * POINT_STRIDE;
    const u = i / pointCount;
    const phi = Math.acos(-1 + 2 * u);
    const theta = Math.sqrt(pointCount * Math.PI) * phi;
    
    let x1, y1, z1, x2, y2, z2;
    
    x1 = Math.sin(phi) * Math.cos(theta);
    y1 = Math.sin(phi) * Math.sin(theta);
    z1 = Math.cos(phi);
    
    const cubeSize = 0.8;
    const perDim = Math.ceil(Math.pow(pointCount, 1/3));
    const xi = (i % perDim) / perDim;
    const yi = (Math.floor(i / perDim) % perDim) / perDim;
    const zi = Math.floor(i / (perDim * perDim)) / perDim;
    x2 = (xi - 0.5) * 2 * cubeSize;
    y2 = (yi - 0.5) * 2 * cubeSize;
    z2 = (zi - 0.5) * 2 * cubeSize;
    
    const x = x1 * (1 - morphPhase) + x2 * morphPhase;
    const y = y1 * (1 - morphPhase) + y2 * morphPhase;
    const z = z1 * (1 - morphPhase) + z2 * morphPhase;
    
    const rotation = t * Math.PI * 2;
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    const rx = x * cosR - z * sinR;
    const rz = x * sinR + z * cosR;
    
    data[idx]     = rx;
    data[idx + 1] = y;
    data[idx + 2] = rz;
    
    const r = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 + t * Math.PI * 2);
    const g = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 + t * Math.PI * 2 + 2);
    const b = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 + t * Math.PI * 2 + 4);
    
    data[idx + 3] = r;
    data[idx + 4] = g;
    data[idx + 5] = b;
  }
  
  return Buffer.from(data.buffer);
}

function main() {
  const args = process.argv.slice(2);
  const outputDir = args[0] || './data';
  const frameCount = parseInt(args[1] || '120', 10);
  const pointCount = parseInt(args[2] || '100000', 10);
  const mode = args[3] || 'swirl';
  
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  
  console.log(`Generating ${frameCount} point cloud frames...`);
  console.log(`Points per frame: ${pointCount.toLocaleString()}`);
  console.log(`Mode: ${mode}`);
  console.log(`Output directory: ${outputDir}`);
  console.log();
  
  const generators = {
    sphere: generatePointCloudFrame,
    swirl: generateSwirlingPointCloud,
    balls: generateBouncingBalls,
    morph: generateMorphingPointCloud,
  };
  
  const generator = generators[mode] || generateSwirlingPointCloud;
  
  let totalSize = 0;
  
  for (let i = 0; i < frameCount; i++) {
    const frameData = generator(i, frameCount, pointCount);
    const fileName = `frame_${i.toString().padStart(6, '0')}.bin`;
    const filePath = path.join(outputDir, fileName);
    
    fs.writeFileSync(filePath, frameData);
    totalSize += frameData.length;
    
    const progress = ((i + 1) / frameCount * 100).toFixed(1);
    process.stdout.write(`\rProgress: ${progress}% (${i + 1}/${frameCount})`);
  }
  
  console.log();
  console.log();
  console.log('Generation complete!');
  console.log(`Total frames: ${frameCount}`);
  console.log(`Total data size: ${(totalSize / 1024 / 1024 / 1024).toFixed(2)} GB`);
  console.log(`Frame size: ${(pointCount * POINT_SIZE / 1024 / 1024).toFixed(2)} MB per frame`);
  console.log();
  console.log('To start the server:');
  console.log(`  DATA_DIR=${outputDir} npm start`);
}

main();

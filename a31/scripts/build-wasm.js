const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const wasmDir = path.resolve(__dirname, '../src/wasm');
const outputDir = path.resolve(__dirname, '../src/wasm');

const sourceFile = path.join(wasmDir, 'pointcloud_processor.c');
const outputFile = path.join(outputDir, 'pointcloud_processor.wasm');
const jsOutputFile = path.join(outputDir, 'pointcloud_processor.js');

const wasmStub = path.join(outputDir, 'pointcloud_processor.stub.wasm');

function buildWasm() {
  console.log('Building WebAssembly modules...');

  try {
    console.log('Checking for Emscripten...');
    execSync('emcc --version', { stdio: 'ignore' });
    
    console.log('Compiling pointcloud_processor.c with Emscripten...');
    
    const args = [
      sourceFile,
      '-o', jsOutputFile,
      '-O3',
      '-s', 'EXPORTED_FUNCTIONS=["_voxel_downsample","_uniform_downsample","_random_downsample","_calculate_bounding_box","_adaptive_downsample","_malloc","_free"]',
      '-s', 'EXPORTED_RUNTIME_METHODS=["ccall","cwrap","getValue","setValue","UTF8ToString","stringToUTF8"]',
      '-s', 'ALLOW_MEMORY_GROWTH=1',
      '-s', 'TOTAL_MEMORY=134217728',
      '-s', 'MODULARIZE=1',
      '-s', 'EXPORT_ES6=1',
      '-s', 'USE_ES6_IMPORT_META=0',
      '-s', 'ENVIRONMENT="web"',
      '--no-entry'
    ];

    execSync(`emcc ${args.join(' ')}`, { stdio: 'inherit', cwd: wasmDir });
    
    console.log('WebAssembly build completed successfully!');
    console.log(`Output: ${jsOutputFile}`);
    console.log(`Output: ${outputFile}`);
    
    return true;
  } catch (err) {
    console.log('Emscripten not found or build failed.');
    console.log('Creating placeholder WASM files...');
    
    createWasmStub();
    createWasmJsFallback();
    
    console.log('Placeholder files created.');
    console.log('Note: To build optimized WASM, install Emscripten and run: npm run build:wasm');
    
    return false;
  }
}

function createWasmStub() {
  const stub = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d,
    0x01, 0x00, 0x00, 0x00
  ]);
  
  fs.writeFileSync(wasmStub, stub);
  
  if (!fs.existsSync(outputFile)) {
    fs.copyFileSync(wasmStub, outputFile);
  }
}

function createWasmJsFallback() {
  const fallbackCode = `
const POINT_STRIDE = 6;
const POINT_SIZE = POINT_STRIDE * 4;

function voxelDownsample(inputPoints, inputCount, outputPoints, outputCapacity, voxelSize) {
  if (inputCount === 0 || outputCapacity === 0 || voxelSize <= 0) return 0;
  
  const invVoxelSize = 1 / voxelSize;
  const voxelMap = new Map();
  
  for (let i = 0; i < inputCount; i++) {
    const base = i * POINT_STRIDE;
    const x = inputPoints[base];
    const y = inputPoints[base + 1];
    const z = inputPoints[base + 2];
    const r = inputPoints[base + 3];
    const g = inputPoints[base + 4];
    const b = inputPoints[base + 5];
    
    const vx = Math.floor(x * invVoxelSize);
    const vy = Math.floor(y * invVoxelSize);
    const vz = Math.floor(z * invVoxelSize);
    const key = \`\${vx},\${vy},\${vz}\`;
    
    if (voxelMap.has(key)) {
      const v = voxelMap.get(key);
      v.sumX += x; v.sumY += y; v.sumZ += z;
      v.sumR += r; v.sumG += g; v.sumB += b;
      v.count++;
    } else {
      voxelMap.set(key, {
        sumX: x, sumY: y, sumZ: z,
        sumR: r, sumG: g, sumB: b,
        count: 1
      });
    }
  }
  
  let outputCount = 0;
  for (const v of voxelMap.values()) {
    if (outputCount >= outputCapacity) break;
    const invCount = 1 / v.count;
    const outBase = outputCount * POINT_STRIDE;
    
    outputPoints[outBase]     = v.sumX * invCount;
    outputPoints[outBase + 1] = v.sumY * invCount;
    outputPoints[outBase + 2] = v.sumZ * invCount;
    outputPoints[outBase + 3] = v.sumR * invCount;
    outputPoints[outBase + 4] = v.sumG * invCount;
    outputPoints[outBase + 5] = v.sumB * invCount;
    
    outputCount++;
  }
  
  return outputCount;
}

function uniformDownsample(inputPoints, inputCount, outputPoints, outputCapacity, stride) {
  if (inputCount === 0 || outputCapacity === 0 || stride === 0) return 0;
  
  let outputCount = 0;
  for (let i = 0; i < inputCount && outputCount < outputCapacity; i += stride) {
    const inBase = i * POINT_STRIDE;
    const outBase = outputCount * POINT_STRIDE;
    
    outputPoints[outBase]     = inputPoints[inBase];
    outputPoints[outBase + 1] = inputPoints[inBase + 1];
    outputPoints[outBase + 2] = inputPoints[inBase + 2];
    outputPoints[outBase + 3] = inputPoints[inBase + 3];
    outputPoints[outBase + 4] = inputPoints[inBase + 4];
    outputPoints[outBase + 5] = inputPoints[inBase + 5];
    
    outputCount++;
  }
  
  return outputCount;
}

function randomDownsample(inputPoints, inputCount, outputPoints, outputCapacity, keepRatio) {
  if (inputCount === 0 || outputCapacity === 0 || keepRatio <= 0 || keepRatio > 1) return 0;
  
  let targetCount = Math.floor(inputCount * keepRatio);
  if (targetCount > outputCapacity) targetCount = outputCapacity;
  if (targetCount === 0) targetCount = 1;
  
  const step = inputCount / targetCount;
  let outputCount = 0;
  
  for (let i = 0; i < targetCount; i++) {
    let idx = Math.floor(i * step);
    if (idx >= inputCount) idx = inputCount - 1;
    
    const inBase = idx * POINT_STRIDE;
    const outBase = outputCount * POINT_STRIDE;
    
    outputPoints[outBase]     = inputPoints[inBase];
    outputPoints[outBase + 1] = inputPoints[inBase + 1];
    outputPoints[outBase + 2] = inputPoints[inBase + 2];
    outputPoints[outBase + 3] = inputPoints[inBase + 3];
    outputPoints[outBase + 4] = inputPoints[inBase + 4];
    outputPoints[outBase + 5] = inputPoints[inBase + 5];
    
    outputCount++;
  }
  
  return outputCount;
}

function calculateBoundingBox(points, count, minOut, maxOut) {
  if (count === 0) {
    minOut[0] = minOut[1] = minOut[2] = 0;
    maxOut[0] = maxOut[1] = maxOut[2] = 0;
    return;
  }
  
  let minX = points[0], minY = points[1], minZ = points[2];
  let maxX = minX, maxY = minY, maxZ = minZ;
  
  for (let i = 1; i < count; i++) {
    const base = i * POINT_STRIDE;
    const x = points[base];
    const y = points[base + 1];
    const z = points[base + 2];
    
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  
  minOut[0] = minX; minOut[1] = minY; minOut[2] = minZ;
  maxOut[0] = maxX; maxOut[1] = maxY; maxOut[2] = maxZ;
}

function adaptiveDownsample(inputPoints, inputCount, outputPoints, outputCapacity, targetPointCount) {
  if (inputCount === 0 || outputCapacity === 0 || targetPointCount === 0) return 0;
  
  if (inputCount <= targetPointCount) {
    const copyCount = Math.min(inputCount, outputCapacity);
    outputPoints.set(inputPoints.subarray(0, copyCount * POINT_STRIDE));
    return copyCount;
  }
  
  const ratio = targetPointCount / inputCount;
  return randomDownsample(inputPoints, inputCount, outputPoints, outputCapacity, ratio);
}

const PointCloudProcessorModule = {
  voxel_downsample: voxelDownsample,
  uniform_downsample: uniformDownsample,
  random_downsample: randomDownsample,
  calculate_bounding_box: calculateBoundingBox,
  adaptive_downsample: adaptiveDownsample,
  
  cwrap: function(name, returnType, argTypes) {
    const func = PointCloudProcessorModule[name];
    return function(...args) {
      if (name === 'voxel_downsample') {
        return func(...args);
      } else if (name === 'uniform_downsample') {
        return func(...args);
      } else if (name === 'random_downsample') {
        return func(...args);
      } else if (name === 'calculate_bounding_box') {
        return func(...args);
      } else if (name === 'adaptive_downsample') {
        return func(...args);
      }
      return func(...args);
    };
  },
  
  _malloc: function(size) {
    return new Float32Array(Math.ceil(size / 4));
  },
  
  _free: function() {},
  
  HEAPF32: { buffer: new ArrayBuffer(134217728) }
};

export default function Module() {
  return Promise.resolve(PointCloudProcessorModule);
}

export { POINT_STRIDE, POINT_SIZE };
`;

  fs.writeFileSync(jsOutputFile, fallbackCode);
}

buildWasm();

<template>
  <div class="block-canvas" @click="handleCanvasClick" @mousemove="handleMouseMove" @mouseup="handleMouseUp">
    <div class="canvas-grid" ref="canvasRef">
      <svg class="grid-svg" width="2000" height="2000">
        <defs>
          <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>
          </pattern>
          <pattern id="gridLarge" width="200" height="200" patternUnits="userSpaceOnUse">
            <path d="M 200 0 L 0 0 0 200" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="2"/>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid)" />
        <rect width="100%" height="100%" fill="url(#gridLarge)" />
        <line x1="1000" y1="0" x2="1000" y2="2000" stroke="rgba(255,255,255,0.3)" stroke-width="2" />
        <line x1="0" y1="1000" x2="2000" y2="1000" stroke="rgba(255,255,255,0.3)" stroke-width="2" />
      </svg>

      <div
        v-for="block in levelStore.currentLevel.blocks"
        :key="block.id"
        class="block-item"
        :class="{ selected: levelStore.selectedBlockId === block.id, dragging: dragState.dragging && dragState.blockId === block.id }"
        :style="getBlockStyle(block)"
        @mousedown.stop="startDrag($event, block)"
        @click.stop="levelStore.selectBlock(block.id)"
      >
        <div class="block-shape" :class="block.type">
          <div v-if="block.type === 'circle'" class="circle-shape" :style="getCircleStyle(block)"></div>
          <div v-else-if="block.type === 'triangle'" class="triangle-shape" :style="getTriangleStyle(block)"></div>
          <div v-else class="rect-shape" :style="getRectStyle(block)"></div>
        </div>
        <div class="block-label">{{ block.type }}</div>
        <div v-if="block.isStatic" class="static-badge">🔒</div>
      </div>
    </div>

    <div class="canvas-info">
      <span>积木数量: {{ levelStore.currentLevel.blocks.length }}</span>
      <span v-if="levelStore.selectedBlock">
        选中: {{ levelStore.selectedBlock.type }} ({{ Math.round(levelStore.selectedBlock.x) }}, {{ Math.round(levelStore.selectedBlock.y) }})
      </span>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive } from 'vue';
import { useLevelStore } from '../stores/level';

const levelStore = useLevelStore();
const canvasRef = ref(null);

const dragState = reactive({
  dragging: false,
  blockId: null,
  startX: 0,
  startY: 0,
  blockStartX: 0,
  blockStartY: 0
});

function getBlockStyle(block) {
  return {
    left: `${1000 + block.x}px`,
    top: `${1000 + block.y}px`,
    width: `${block.width}px`,
    height: `${block.height}px`,
    transform: `translate(-50%, -50%) rotate(${block.rotation}deg)`,
    zIndex: levelStore.selectedBlockId === block.id ? 100 : 10
  };
}

function getRectStyle(block) {
  return {
    background: block.color,
    width: '100%',
    height: '100%',
    borderRadius: block.type === 'platform' ? '4px' : '8px',
    boxShadow: `0 4px 12px ${block.color}40`
  };
}

function getCircleStyle(block) {
  const size = Math.min(block.width, block.height);
  return {
    background: block.color,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    boxShadow: `0 4px 12px ${block.color}40`
  };
}

function getTriangleStyle(block) {
  const size = Math.min(block.width, block.height);
  return {
    width: 0,
    height: 0,
    borderLeft: `${size / 2}px solid transparent`,
    borderRight: `${size / 2}px solid transparent`,
    borderBottom: `${size}px solid ${block.color}`,
    filter: `drop-shadow(0 4px 8px ${block.color}40)`
  };
}

function startDrag(event, block) {
  dragState.dragging = true;
  dragState.blockId = block.id;
  dragState.startX = event.clientX;
  dragState.startY = event.clientY;
  dragState.blockStartX = block.x;
  dragState.blockStartY = block.y;
  levelStore.selectBlock(block.id);
}

function handleMouseMove(event) {
  if (!dragState.dragging || !dragState.blockId) return;

  const scale = 1;
  const deltaX = (event.clientX - dragState.startX) / scale;
  const deltaY = (event.clientY - dragState.startY) / scale;

  levelStore.updateBlock(dragState.blockId, {
    x: dragState.blockStartX + deltaX,
    y: dragState.blockStartY + deltaY
  });
}

function handleMouseUp() {
  dragState.dragging = false;
  dragState.blockId = null;
}

function handleCanvasClick() {
  levelStore.clearSelection();
}
</script>

<style scoped>
.block-canvas {
  width: 100%;
  height: 100%;
  overflow: auto;
  position: relative;
}

.canvas-grid {
  position: relative;
  width: 2000px;
  height: 2000px;
  min-width: 100%;
  min-height: 100%;
}

.grid-svg {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
}

.block-item {
  position: absolute;
  cursor: move;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: box-shadow 0.2s ease;
}

.block-item.selected {
  outline: 3px solid #FFD700;
  outline-offset: 3px;
  border-radius: 4px;
}

.block-item.dragging {
  opacity: 0.8;
  cursor: grabbing;
}

.block-shape {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.block-label {
  position: absolute;
  bottom: -20px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
  white-space: nowrap;
  pointer-events: none;
}

.static-badge {
  position: absolute;
  top: -10px;
  right: -10px;
  font-size: 14px;
}

.canvas-info {
  position: fixed;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(0, 0, 0, 0.7);
  color: white;
  padding: 8px 16px;
  border-radius: 20px;
  font-size: 13px;
  display: flex;
  gap: 20px;
  backdrop-filter: blur(10px);
}
</style>

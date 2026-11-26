<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { CaptureRecord, extractCaptureText, getCaptureImageUrl } from '../api/captures';

type Tool = 'arrow' | 'rect' | 'step' | 'text' | 'blur';

interface Annotation {
  tool: Tool;
  color: string;
  lineWidth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  text?: string;
  stepNumber?: number;
}

const props = defineProps<{
  capture: CaptureRecord;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'saved', payload: { title: string; imageDataUrl: string; width: number; height: number }): void;
  (e: 'copied'): void;
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const baseImage = ref<HTMLImageElement | null>(null);
const title = ref(props.capture.title);
const activeTool = ref<Tool>('arrow');
const activeColor = ref('#ef4444');
const lineWidth = ref(4);
const annotations = ref<Annotation[]>([]);
const draft = ref<Annotation | null>(null);
const isDrawing = ref(false);
const saving = ref(false);
const ocrLoading = ref(false);
const ocrModalOpen = ref(false);
const ocrText = ref('');
const ocrConfidence = ref(0);
const ocrCopied = ref(false);

const colors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ffffff', '#000000'];

function nextStepNumber(): number {
  const steps = annotations.value.filter((a) => a.tool === 'step');
  return steps.length + 1;
}

function loadBaseImage() {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    baseImage.value = img;
    const canvas = canvasRef.value;
    if (!canvas) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    redraw();
  };
  img.src = getCaptureImageUrl(props.capture.id, props.capture.updatedAt);
}

function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number, color: string) {
  const headLen = Math.max(14, width * 4);
  const angle = Math.atan2(y2 - y1, x2 - x1);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPixelate(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  const rx = Math.max(0, Math.floor(Math.min(x1, x2)));
  const ry = Math.max(0, Math.floor(Math.min(y1, y2)));
  const rw = Math.floor(Math.abs(x2 - x1));
  const rh = Math.floor(Math.abs(y2 - y1));
  if (rw < 4 || rh < 4) return;

  const blockSize = 12;
  const imgData = ctx.getImageData(rx, ry, rw, rh);
  const data = imgData.data;

  for (let y = 0; y < rh; y += blockSize) {
    for (let x = 0; x < rw; x += blockSize) {
      const idx = (y * rw + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      for (let by = 0; by < blockSize && y + by < rh; by++) {
        for (let bx = 0; bx < blockSize && x + bx < rw; bx++) {
          const p = ((y + by) * rw + (x + bx)) * 4;
          data[p] = r;
          data[p + 1] = g;
          data[p + 2] = b;
          data[p + 3] = a;
        }
      }
    }
  }
  ctx.putImageData(imgData, rx, ry);
}

function drawAnnotation(ctx: CanvasRenderingContext2D, ann: Annotation) {
  if (ann.tool === 'arrow') {
    drawArrow(ctx, ann.x1, ann.y1, ann.x2, ann.y2, ann.lineWidth, ann.color);
  } else if (ann.tool === 'rect') {
    ctx.save();
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.lineWidth;
    ctx.strokeRect(ann.x1, ann.y1, ann.x2 - ann.x1, ann.y2 - ann.y1);
    ctx.restore();
  } else if (ann.tool === 'blur') {
    drawPixelate(ctx, ann.x1, ann.y1, ann.x2, ann.y2);
  } else if (ann.tool === 'step') {
    const radius = 18;
    ctx.save();
    ctx.fillStyle = ann.color;
    ctx.beginPath();
    ctx.arc(ann.x1, ann.y1, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(ann.stepNumber ?? 1), ann.x1, ann.y1 + 1);
    ctx.restore();
  } else if (ann.tool === 'text' && ann.text) {
    ctx.save();
    const fontSize = Math.max(18, ann.lineWidth * 5);
    ctx.font = `bold ${fontSize}px Segoe UI, sans-serif`;
    const metrics = ctx.measureText(ann.text);
    const pad = 6;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.fillRect(ann.x1 - pad, ann.y1 - fontSize, metrics.width + pad * 2, fontSize + pad * 1.5);
    ctx.fillStyle = ann.color;
    ctx.fillText(ann.text, ann.x1, ann.y1);
    ctx.restore();
  }
}

function redraw() {
  const canvas = canvasRef.value;
  const img = baseImage.value;
  if (!canvas || !img) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);

  for (const ann of annotations.value) {
    drawAnnotation(ctx, ann);
  }
  if (draft.value) {
    drawAnnotation(ctx, draft.value);
  }
}

function getCanvasPoint(e: MouseEvent): { x: number; y: number } {
  const canvas = canvasRef.value!;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top) * scaleY,
  };
}

function onPointerDown(e: MouseEvent) {
  const { x, y } = getCanvasPoint(e);

  if (activeTool.value === 'step') {
    annotations.value.push({
      tool: 'step',
      color: activeColor.value,
      lineWidth: lineWidth.value,
      x1: x,
      y1: y,
      x2: x,
      y2: y,
      stepNumber: nextStepNumber(),
    });
    redraw();
    return;
  }

  if (activeTool.value === 'text') {
    const label = window.prompt('Texto de la anotación:');
    if (label && label.trim()) {
      annotations.value.push({
        tool: 'text',
        color: activeColor.value,
        lineWidth: lineWidth.value,
        x1: x,
        y1: y,
        x2: x,
        y2: y,
        text: label.trim(),
      });
      redraw();
    }
    return;
  }

  isDrawing.value = true;
  draft.value = {
    tool: activeTool.value,
    color: activeColor.value,
    lineWidth: lineWidth.value,
    x1: x,
    y1: y,
    x2: x,
    y2: y,
  };
}

function onPointerMove(e: MouseEvent) {
  if (!isDrawing.value || !draft.value) return;
  const { x, y } = getCanvasPoint(e);
  draft.value = { ...draft.value, x2: x, y2: y };
  redraw();
}

function onPointerUp() {
  if (!isDrawing.value || !draft.value) return;
  isDrawing.value = false;
  annotations.value.push(draft.value);
  draft.value = null;
  redraw();
}

function undo() {
  annotations.value.pop();
  redraw();
}

function clearAll() {
  annotations.value = [];
  redraw();
}

async function copyToClipboard() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const dataUrl = canvas.toDataURL('image/png');
  if (window.kaptura) {
    await window.kaptura.copyImageDataUrl(dataUrl);
    emit('copied');
  } else {
    const blob = await (await fetch(dataUrl)).blob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    emit('copied');
  }
}

async function runOcr() {
  ocrLoading.value = true;
  ocrCopied.value = false;
  try {
    const res = await extractCaptureText(props.capture.id);
    ocrText.value = res.text || '(No se detectó texto en la imagen)';
    ocrConfidence.value = res.confidence;
    ocrModalOpen.value = true;
  } catch (err) {
    ocrText.value = err instanceof Error ? err.message : 'Error ejecutando OCR';
    ocrConfidence.value = 0;
    ocrModalOpen.value = true;
  } finally {
    ocrLoading.value = false;
  }
}

async function copyOcrText() {
  await navigator.clipboard.writeText(ocrText.value);
  ocrCopied.value = true;
  setTimeout(() => {
    ocrCopied.value = false;
  }, 1800);
}

async function save() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  saving.value = true;
  try {
    const imageDataUrl = canvas.toDataURL('image/png');
    emit('saved', {
      title: title.value,
      imageDataUrl,
      width: canvas.width,
      height: canvas.height,
    });
  } finally {
    saving.value = false;
  }
}

function onKeyDown(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null;
  const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

  if (e.key === 'Escape' && !isTyping) {
    emit('close');
    return;
  }

  if (e.ctrlKey || e.metaKey) {
    const key = e.key.toLowerCase();
    if (key === 'z' && !isTyping) {
      e.preventDefault();
      undo();
    } else if (key === 's') {
      e.preventDefault();
      void save();
    } else if (key === 'c' && !isTyping) {
      e.preventDefault();
      void copyToClipboard();
    }
  }
}

onMounted(() => {
  loadBaseImage();
  window.addEventListener('keydown', onKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});
watch(() => props.capture.id, () => {
  title.value = props.capture.title;
  annotations.value = [];
  loadBaseImage();
});
</script>

<template>
  <div class="editor-shell">
    <header class="editor-toolbar">
      <div class="toolbar-group">
        <button @click="emit('close')">← Volver</button>
        <input v-model="title" type="text" class="title-input" placeholder="Título de la captura" />
      </div>

      <div class="toolbar-group">
        <button :class="{ primary: activeTool === 'arrow' }" @click="activeTool = 'arrow'">↗ Flecha</button>
        <button :class="{ primary: activeTool === 'rect' }" @click="activeTool = 'rect'">▭ Recuadro</button>
        <button :class="{ primary: activeTool === 'step' }" @click="activeTool = 'step'">① Paso</button>
        <button :class="{ primary: activeTool === 'text' }" @click="activeTool = 'text'">T Texto</button>
        <button :class="{ primary: activeTool === 'blur' }" @click="activeTool = 'blur'">▦ Pixelar</button>
      </div>

      <div class="toolbar-group">
        <span
          v-for="c in colors"
          :key="c"
          class="color-dot"
          :class="{ active: activeColor === c }"
          :style="{ background: c }"
          @click="activeColor = c"
        />
        <input v-model.number="lineWidth" type="range" min="2" max="12" title="Grosor" />
      </div>

      <div class="toolbar-group">
        <button :disabled="annotations.length === 0" title="Deshacer (Ctrl+Z)" @click="undo">Deshacer</button>
        <button :disabled="annotations.length === 0" @click="clearAll">Limpiar</button>
        <button :disabled="ocrLoading" title="Extraer texto (OCR)" @click="runOcr">
          {{ ocrLoading ? '⏳ OCR...' : '🔍 OCR' }}
        </button>
        <button title="Copiar al portapapeles (Ctrl+C)" @click="copyToClipboard">📋 Copiar</button>
        <button class="primary" :disabled="saving" title="Guardar cambios (Ctrl+S)" @click="save">
          {{ saving ? 'Guardando...' : '💾 Guardar' }}
        </button>
      </div>
    </header>

    <main class="canvas-stage">
      <canvas
        ref="canvasRef"
        class="editor-canvas"
        @mousedown="onPointerDown"
        @mousemove="onPointerMove"
        @mouseup="onPointerUp"
        @mouseleave="onPointerUp"
      />
    </main>

    <div v-if="ocrModalOpen" class="modal-backdrop" @click.self="ocrModalOpen = false">
      <div class="modal-card">
        <div class="modal-header">
          <strong>Texto extraído (OCR · {{ ocrConfidence }}% confianza)</strong>
          <button @click="ocrModalOpen = false">✕</button>
        </div>
        <textarea v-model="ocrText" class="ocr-textarea" rows="10" />
        <div class="modal-actions">
          <button class="primary" @click="copyOcrText">
            {{ ocrCopied ? '✓ Copiado' : '📋 Copiar texto' }}
          </button>
          <button @click="ocrModalOpen = false">Cerrar</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.editor-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.editor-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.toolbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.title-input {
  width: 220px;
}

.color-dot {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  cursor: pointer;
  border: 2px solid transparent;
}

.color-dot.active {
  border-color: #fff;
  transform: scale(1.15);
}

.canvas-stage {
  flex: 1;
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: #090e1a;
}

.editor-canvas {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border: 1px solid var(--border);
  border-radius: 6px;
  cursor: crosshair;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.72);
  display: grid;
  place-items: center;
  z-index: 40;
}

.modal-card {
  width: min(620px, 92vw);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.6);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ocr-textarea {
  width: 100%;
  background: #0b1220;
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  font-family: 'Consolas', 'Segoe UI', monospace;
  font-size: 13px;
  resize: vertical;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import {
  CaptureRecord,
  Workspace,
  createWorkspace,
  deleteCapture,
  exportGuideDocx,
  exportGuideHtml,
  exportGuidePdf,
  fetchCaptures,
  fetchWorkspaces,
  getCaptureImageUrl,
  updateCapture,
} from './api/captures';
import AnnotationEditor from './components/AnnotationEditor.vue';

const workspaces = ref<Workspace[]>([]);
const activeWorkspaceId = ref<string>('default');
const captures = ref<CaptureRecord[]>([]);
const selectedIds = ref<string[]>([]);
const editingCapture = ref<CaptureRecord | null>(null);
const newWorkspaceName = ref('');
const toast = ref('');
const loading = ref(false);
const isDesktop = Boolean(window.kaptura);

let unsubscribeCapture: (() => void) | null = null;

const activeWorkspace = computed(() =>
  workspaces.value.find((w) => w.id === activeWorkspaceId.value),
);

function showToast(msg: string) {
  toast.value = msg;
  setTimeout(() => {
    if (toast.value === msg) toast.value = '';
  }, 2600);
}

async function loadAll() {
  loading.value = true;
  try {
    workspaces.value = await fetchWorkspaces();
    if (!workspaces.value.some((w) => w.id === activeWorkspaceId.value) && workspaces.value[0]) {
      activeWorkspaceId.value = workspaces.value[0].id;
    }
    captures.value = await fetchCaptures(activeWorkspaceId.value);
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Error conectando con el backend NestJS');
  } finally {
    loading.value = false;
  }
}

async function selectWorkspace(id: string) {
  activeWorkspaceId.value = id;
  selectedIds.value = [];
  captures.value = await fetchCaptures(id);
}

async function handleAddWorkspace() {
  const name = newWorkspaceName.value.trim();
  if (!name) return;
  const created = await createWorkspace(name);
  workspaces.value.push(created);
  newWorkspaceName.value = '';
  await selectWorkspace(created.id);
  showToast(`Workspace "${created.name}" creado`);
}

async function triggerRegionCapture() {
  if (!window.kaptura) {
    showToast('La captura de escritorio solo está disponible dentro de la app Electron.');
    return;
  }
  await window.kaptura.captureRegion(activeWorkspaceId.value);
}

async function triggerFullscreenCapture() {
  if (!window.kaptura) {
    showToast('La captura de escritorio solo está disponible dentro de la app Electron.');
    return;
  }
  await window.kaptura.captureFullscreen(activeWorkspaceId.value);
}

function toggleSelect(id: string) {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((x) => x !== id);
  } else {
    selectedIds.value.push(id);
  }
}

async function handleDelete(cap: CaptureRecord) {
  await deleteCapture(cap.id);
  selectedIds.value = selectedIds.value.filter((x) => x !== cap.id);
  captures.value = captures.value.filter((c) => c.id !== cap.id);
  showToast('Captura eliminada');
}

async function handleEditorSaved(payload: {
  title: string;
  imageDataUrl: string;
  width: number;
  height: number;
}) {
  if (!editingCapture.value) return;
  const updated = await updateCapture(editingCapture.value.id, payload);
  captures.value = captures.value.map((c) => (c.id === updated.id ? updated : c));
  editingCapture.value = null;
  showToast('Cambios guardados en Kaptura');
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function handleExportGuide(format: 'html' | 'pdf' | 'docx') {
  if (selectedIds.value.length === 0) return;
  const title = `Guía - ${activeWorkspace.value?.name ?? 'Kaptura'}`;
  const slug = title.toLowerCase().replace(/\s+/g, '-');

  if (format === 'html') {
    const html = await exportGuideHtml(title, selectedIds.value);
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${slug}.html`);
    showToast('Guía HTML exportada');
  } else if (format === 'pdf') {
    const blob = await exportGuidePdf(title, selectedIds.value);
    downloadBlob(blob, `${slug}.pdf`);
    showToast('Guía PDF exportada');
  } else {
    const blob = await exportGuideDocx(title, selectedIds.value);
    downloadBlob(blob, `${slug}.docx`);
    showToast('Guía Word (.docx) exportada');
  }
}

onMounted(async () => {
  await loadAll();
  if (window.kaptura) {
    unsubscribeCapture = window.kaptura.onCaptureCreated(async () => {
      await loadAll();
      showToast('Nueva captura guardada y copiada al portapapeles');
    });
  }
});

onUnmounted(() => {
  unsubscribeCapture?.();
});
</script>

<template>
  <AnnotationEditor
    v-if="editingCapture"
    :capture="editingCapture"
    @close="editingCapture = null"
    @saved="handleEditorSaved"
    @copied="showToast('Imagen copiada al portapapeles')"
  />

  <div v-else class="app-layout">
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-badge">K</span>
        <div>
          <h1>Kaptura</h1>
          <small>Workspace &amp; Editor</small>
        </div>
      </div>

      <div class="capture-actions">
        <button class="primary" @click="triggerRegionCapture">✂ Capturar Región</button>
        <button @click="triggerFullscreenCapture">🖥 Pantalla Completa</button>
        <small class="shortcut-hint" v-if="isDesktop">Atajos: Ctrl+Shift+S · Ctrl+Shift+F</small>
      </div>

      <div class="section-label">Workspaces</div>
      <nav class="workspace-list">
        <button
          v-for="ws in workspaces"
          :key="ws.id"
          class="workspace-item"
          :class="{ active: ws.id === activeWorkspaceId }"
          @click="selectWorkspace(ws.id)"
        >
          📁 {{ ws.name }}
        </button>
      </nav>

      <form class="new-ws" @submit.prevent="handleAddWorkspace">
        <input v-model="newWorkspaceName" type="text" placeholder="Nuevo workspace..." />
        <button type="submit">+</button>
      </form>
    </aside>

    <main class="content">
      <header class="topbar">
        <div>
          <h2>{{ activeWorkspace?.name ?? 'Capturas' }}</h2>
          <span class="count">{{ captures.length }} capturas</span>
        </div>

        <div class="topbar-actions">
          <template v-if="selectedIds.length > 0">
            <button @click="handleExportGuide('html')">📄 HTML ({{ selectedIds.length }})</button>
            <button class="primary" @click="handleExportGuide('pdf')">📕 PDF ({{ selectedIds.length }})</button>
            <button class="primary" @click="handleExportGuide('docx')">📘 Word ({{ selectedIds.length }})</button>
          </template>
          <button @click="loadAll">↻ Actualizar</button>
        </div>
      </header>

      <div v-if="loading" class="empty-state">Cargando capturas...</div>
      <div v-else-if="captures.length === 0" class="empty-state">
        <p>Todavía no hay capturas en este workspace.</p>
        <p>Usa <strong>Capturar Región</strong> o presiona <code>Ctrl + Shift + S</code>.</p>
      </div>

      <div v-else class="grid">
        <article
          v-for="cap in captures"
          :key="cap.id"
          class="card"
          :class="{ selected: selectedIds.includes(cap.id) }"
        >
          <div class="thumb-wrap" @click="editingCapture = cap">
            <img :src="getCaptureImageUrl(cap.id, cap.updatedAt)" :alt="cap.title" />
          </div>
          <div class="card-body">
            <div class="card-title" :title="cap.title">{{ cap.title }}</div>
            <div class="card-meta">
              {{ cap.width }}×{{ cap.height }} · {{ new Date(cap.createdAt).toLocaleTimeString() }}
            </div>
            <div class="card-actions">
              <button @click="editingCapture = cap">✏ Editar</button>
              <button @click="toggleSelect(cap.id)">
                {{ selectedIds.includes(cap.id) ? '✓ Guía' : '+ Guía' }}
              </button>
              <button class="danger" @click="handleDelete(cap)">🗑</button>
            </div>
          </div>
        </article>
      </div>
    </main>

    <div v-if="toast" class="toast">{{ toast }}</div>
  </div>
</template>

<style scoped>
.app-layout {
  display: grid;
  grid-template-columns: 260px 1fr;
  height: 100%;
}

.sidebar {
  background: var(--surface);
  border-right: 1px solid var(--border);
  padding: 18px 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand-badge {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: linear-gradient(135deg, #3b82f6, #06b6d4);
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 18px;
  color: #fff;
}

.brand h1 {
  margin: 0;
  font-size: 18px;
}

.brand small {
  color: var(--muted);
  font-size: 12px;
}

.capture-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.shortcut-hint {
  color: var(--muted);
  font-size: 11px;
  text-align: center;
}

.section-label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--muted);
  margin-top: 6px;
}

.workspace-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
  overflow-y: auto;
}

.workspace-item {
  text-align: left;
  background: transparent;
  border-color: transparent;
}

.workspace-item.active {
  background: var(--surface-hover);
  border-color: var(--primary);
}

.new-ws {
  display: flex;
  gap: 6px;
}

.new-ws input {
  flex: 1;
  min-width: 0;
}

.content {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 24px;
  border-bottom: 1px solid var(--border);
}

.topbar h2 {
  margin: 0;
  font-size: 18px;
}

.count {
  font-size: 12px;
  color: var(--muted);
}

.topbar-actions {
  display: flex;
  gap: 8px;
}

.grid {
  padding: 20px 24px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
}

.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.card.selected {
  border-color: var(--primary);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.35);
}

.thumb-wrap {
  height: 155px;
  background: #0b1220;
  display: grid;
  place-items: center;
  cursor: pointer;
  overflow: hidden;
}

.thumb-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.card-body {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.card-title {
  font-weight: 600;
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-meta {
  font-size: 12px;
  color: var(--muted);
}

.card-actions {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}

.card-actions button {
  flex: 1;
  padding: 6px 8px;
  font-size: 12px;
}

.card-actions button.danger {
  flex: 0 0 auto;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  gap: 4px;
}

.toast {
  position: fixed;
  bottom: 20px;
  right: 20px;
  background: #0f172a;
  border: 1px solid var(--primary);
  color: #fff;
  padding: 10px 16px;
  border-radius: 10px;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
  font-size: 13px;
}
</style>

export const API_BASE = 'http://127.0.0.1:3456/api';

export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
}

export interface CaptureRecord {
  id: string;
  workspaceId: string;
  title: string;
  filename: string;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
}

export function getCaptureImageUrl(id: string, cacheBust?: string): string {
  const q = cacheBust ? `?t=${encodeURIComponent(cacheBust)}` : '';
  return `${API_BASE}/captures/${id}/image${q}`;
}

export async function fetchWorkspaces(): Promise<Workspace[]> {
  const res = await fetch(`${API_BASE}/workspaces`);
  if (!res.ok) throw new Error('No se pudieron cargar los workspaces');
  return res.json();
}

export async function createWorkspace(name: string): Promise<Workspace> {
  const res = await fetch(`${API_BASE}/workspaces`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error('No se pudo crear el workspace');
  return res.json();
}

export async function fetchCaptures(workspaceId?: string): Promise<CaptureRecord[]> {
  const url = workspaceId
    ? `${API_BASE}/captures?workspaceId=${encodeURIComponent(workspaceId)}`
    : `${API_BASE}/captures`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudieron cargar las capturas');
  return res.json();
}

export async function updateCapture(
  id: string,
  payload: { title?: string; workspaceId?: string; imageDataUrl?: string; width?: number; height?: number },
): Promise<CaptureRecord> {
  const res = await fetch(`${API_BASE}/captures/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('No se pudo actualizar la captura');
  return res.json();
}

export async function deleteCapture(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/captures/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('No se pudo eliminar la captura');
}

export async function extractCaptureText(
  id: string,
  lang = 'spa+eng',
): Promise<{ id: string; text: string; confidence: number }> {
  const res = await fetch(`${API_BASE}/captures/${id}/ocr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lang }),
  });
  if (!res.ok) throw new Error('No se pudo extraer texto con OCR');
  return res.json();
}

export async function exportGuideHtml(title: string, captureIds: string[]): Promise<string> {
  const res = await fetch(`${API_BASE}/guides/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, captureIds }),
  });
  if (!res.ok) throw new Error('No se pudo exportar la guía');
  return res.text();
}

export async function exportGuidePdf(title: string, captureIds: string[]): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guides/export/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, captureIds }),
  });
  if (!res.ok) throw new Error('No se pudo exportar la guía en PDF');
  return res.blob();
}

export async function exportGuideDocx(title: string, captureIds: string[]): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guides/export/docx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, captureIds }),
  });
  if (!res.ok) throw new Error('No se pudo exportar la guía en Word');
  return res.blob();
}

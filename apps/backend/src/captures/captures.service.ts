import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import Tesseract from 'tesseract.js';
import PDFDocument from 'pdfkit';
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import {
  CaptureRecord,
  CreateCaptureDto,
  CreateWorkspaceDto,
  DatabaseSchema,
  ExportGuideDto,
  UpdateCaptureDto,
  Workspace,
} from './capture.types';

const DEFAULT_WORKSPACE_ID = 'default';

@Injectable()
export class CapturesService {
  private readonly dataDir: string;
  private readonly imagesDir: string;
  private readonly dbPath: string;

  constructor() {
    this.dataDir = path.resolve(process.cwd(), 'data');
    this.imagesDir = path.join(this.dataDir, 'images');
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.ensureStorage();
  }

  private ensureStorage(): void {
    fs.mkdirSync(this.imagesDir, { recursive: true });
    if (!fs.existsSync(this.dbPath)) {
      const initial: DatabaseSchema = {
        workspaces: [
          {
            id: DEFAULT_WORKSPACE_ID,
            name: 'General',
            createdAt: new Date().toISOString(),
          },
        ],
        captures: [],
      };
      this.writeDb(initial);
    }
  }

  private readDb(): DatabaseSchema {
    const raw = fs.readFileSync(this.dbPath, 'utf-8');
    return JSON.parse(raw) as DatabaseSchema;
  }

  private writeDb(db: DatabaseSchema): void {
    fs.writeFileSync(this.dbPath, JSON.stringify(db, null, 2), 'utf-8');
  }

  private decodeDataUrl(dataUrl: string): Buffer {
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      throw new BadRequestException('Invalid imageDataUrl format. Expected base64 data URL.');
    }
    return Buffer.from(match[2], 'base64');
  }

  listWorkspaces(): Workspace[] {
    return this.readDb().workspaces;
  }

  createWorkspace(dto: CreateWorkspaceDto): Workspace {
    const name = dto.name?.trim();
    if (!name) {
      throw new BadRequestException('Workspace name is required');
    }
    const db = this.readDb();
    const workspace: Workspace = {
      id: crypto.randomUUID(),
      name,
      createdAt: new Date().toISOString(),
    };
    db.workspaces.push(workspace);
    this.writeDb(db);
    return workspace;
  }

  listCaptures(workspaceId?: string): CaptureRecord[] {
    const db = this.readDb();
    const filtered = workspaceId
      ? db.captures.filter((c) => c.workspaceId === workspaceId)
      : db.captures;
    return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getCapture(id: string): CaptureRecord {
    const db = this.readDb();
    const found = db.captures.find((c) => c.id === id);
    if (!found) {
      throw new NotFoundException(`Capture ${id} not found`);
    }
    return found;
  }

  getCaptureImagePath(id: string): string {
    const record = this.getCapture(id);
    const fullPath = path.join(this.imagesDir, record.filename);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException(`Image file for capture ${id} not found`);
    }
    return fullPath;
  }

  createCapture(dto: CreateCaptureDto): CaptureRecord {
    const buffer = this.decodeDataUrl(dto.imageDataUrl);
    const db = this.readDb();

    const workspaceId =
      dto.workspaceId && db.workspaces.some((w) => w.id === dto.workspaceId)
        ? dto.workspaceId
        : DEFAULT_WORKSPACE_ID;

    const id = crypto.randomUUID();
    const filename = `${id}.png`;
    fs.writeFileSync(path.join(this.imagesDir, filename), buffer);

    const now = new Date().toISOString();
    const record: CaptureRecord = {
      id,
      workspaceId,
      title: dto.title?.trim() || `Captura ${new Date().toLocaleTimeString()}`,
      filename,
      width: dto.width ?? 0,
      height: dto.height ?? 0,
      createdAt: now,
      updatedAt: now,
    };

    db.captures.unshift(record);
    this.writeDb(db);
    return record;
  }

  updateCapture(id: string, dto: UpdateCaptureDto): CaptureRecord {
    const db = this.readDb();
    const index = db.captures.findIndex((c) => c.id === id);
    if (index === -1) {
      throw new NotFoundException(`Capture ${id} not found`);
    }

    const existing = db.captures[index];

    if (dto.imageDataUrl) {
      const buffer = this.decodeDataUrl(dto.imageDataUrl);
      fs.writeFileSync(path.join(this.imagesDir, existing.filename), buffer);
    }

    const updated: CaptureRecord = {
      ...existing,
      title: dto.title !== undefined ? dto.title.trim() || existing.title : existing.title,
      workspaceId: dto.workspaceId ?? existing.workspaceId,
      width: dto.width ?? existing.width,
      height: dto.height ?? existing.height,
      updatedAt: new Date().toISOString(),
    };

    db.captures[index] = updated;
    this.writeDb(db);
    return updated;
  }

  deleteCapture(id: string): { deleted: boolean; id: string } {
    const db = this.readDb();
    const index = db.captures.findIndex((c) => c.id === id);
    if (index === -1) {
      throw new NotFoundException(`Capture ${id} not found`);
    }

    const [removed] = db.captures.splice(index, 1);
    const filePath = path.join(this.imagesDir, removed.filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    this.writeDb(db);
    return { deleted: true, id };
  }

  async extractTextFromCapture(
    id: string,
    lang = 'spa+eng',
  ): Promise<{ id: string; text: string; confidence: number }> {
    const imgPath = this.getCaptureImagePath(id);
    const result = await Tesseract.recognize(imgPath, lang);
    return {
      id,
      text: result.data.text.trim(),
      confidence: Math.round(result.data.confidence),
    };
  }

  exportGuideHtml(dto: ExportGuideDto): string {
    const db = this.readDb();
    const selected = dto.captureIds
      .map((id) => db.captures.find((c) => c.id === id))
      .filter((c): c is CaptureRecord => Boolean(c));

    if (selected.length === 0) {
      throw new BadRequestException('Select at least one capture to export a guide.');
    }

    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const sections = selected
      .map((cap, idx) => {
        const imgPath = path.join(this.imagesDir, cap.filename);
        const base64 = fs.existsSync(imgPath) ? fs.readFileSync(imgPath).toString('base64') : '';
        return `
          <section class="step">
            <h2>Paso ${idx + 1}: ${escapeHtml(cap.title)}</h2>
            <p class="meta">Capturado: ${new Date(cap.createdAt).toLocaleString()}</p>
            <img src="data:image/png;base64,${base64}" alt="${escapeHtml(cap.title)}" />
          </section>
        `;
      })
      .join('\n');

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(dto.title || 'Guía paso a paso - Kaptura')}</title>
  <style>
    body { font-family: Segoe UI, system-ui, sans-serif; max-width: 900px; margin: 40px auto; padding: 0 24px; color: #1e293b; }
    h1 { border-bottom: 2px solid #2563eb; padding-bottom: 12px; }
    .step { margin: 32px 0; page-break-inside: avoid; }
    .step h2 { font-size: 1.2rem; margin-bottom: 4px; color: #0f172a; }
    .meta { font-size: 0.85rem; color: #64748b; margin-top: 0; }
    img { max-width: 100%; border: 1px solid #cbd5e1; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
  </style>
</head>
<body>
  <h1>${escapeHtml(dto.title || 'Guía paso a paso')}</h1>
  ${sections}
</body>
</html>`;
  }

  private getSelectedCaptures(captureIds: string[]): CaptureRecord[] {
    const db = this.readDb();
    const selected = captureIds
      .map((id) => db.captures.find((c) => c.id === id))
      .filter((c): c is CaptureRecord => Boolean(c));

    if (selected.length === 0) {
      throw new BadRequestException('Select at least one capture to export a guide.');
    }
    return selected;
  }

  async exportGuidePdf(dto: ExportGuideDto): Promise<Buffer> {
    const selected = this.getSelectedCaptures(dto.captureIds);

    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 48, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(20).fillColor('#0f172a').text(dto.title || 'Guía paso a paso - Kaptura');
      doc.moveDown(0.5);
      doc.fontSize(10).fillColor('#64748b').text(`Generado con Kaptura · ${new Date().toLocaleString()}`);
      doc.moveDown(1);

      const maxWidth = doc.page.width - 96;

      selected.forEach((cap, idx) => {
        if (idx > 0) doc.addPage();
        doc.fontSize(14).fillColor('#1e293b').text(`Paso ${idx + 1}: ${cap.title}`);
        doc.fontSize(9).fillColor('#64748b').text(`Capturado: ${new Date(cap.createdAt).toLocaleString()}`);
        doc.moveDown(0.6);

        const imgPath = path.join(this.imagesDir, cap.filename);
        if (fs.existsSync(imgPath)) {
          doc.image(imgPath, {
            fit: [maxWidth, doc.page.height - 200],
            align: 'center',
          });
        }
      });

      doc.end();
    });
  }

  async exportGuideDocx(dto: ExportGuideDto): Promise<Buffer> {
    const selected = this.getSelectedCaptures(dto.captureIds);

    const children: Paragraph[] = [
      new Paragraph({
        text: dto.title || 'Guía paso a paso - Kaptura',
        heading: HeadingLevel.TITLE,
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: `Generado con Kaptura · ${new Date().toLocaleString()}`,
            color: '64748B',
            size: 20,
          }),
        ],
        spacing: { after: 300 },
      }),
    ];

    selected.forEach((cap, idx) => {
      children.push(
        new Paragraph({
          text: `Paso ${idx + 1}: ${cap.title}`,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 80 },
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: `Capturado: ${new Date(cap.createdAt).toLocaleString()}`,
              color: '64748B',
              size: 18,
            }),
          ],
          spacing: { after: 120 },
        }),
      );

      const imgPath = path.join(this.imagesDir, cap.filename);
      if (fs.existsSync(imgPath)) {
        const buffer = fs.readFileSync(imgPath);
        const origW = cap.width > 0 ? cap.width : 800;
        const origH = cap.height > 0 ? cap.height : 450;
        const targetW = Math.min(580, origW);
        const targetH = Math.round((origH / origW) * targetW);

        children.push(
          new Paragraph({
            children: [
              new ImageRun({
                type: 'png',
                data: buffer,
                transformation: { width: targetW, height: targetH },
              }),
            ],
            spacing: { after: 280 },
          }),
        );
      }
    });

    const doc = new Document({
      sections: [{ children }],
    });

    return Packer.toBuffer(doc);
  }
}

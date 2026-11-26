import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { CapturesService } from './captures.service';
import {
  CreateCaptureDto,
  CreateWorkspaceDto,
  ExportGuideDto,
  UpdateCaptureDto,
} from './capture.types';

@Controller()
export class CapturesController {
  constructor(
    @Inject(CapturesService) private readonly capturesService: CapturesService,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok', app: 'kaptura', timestamp: new Date().toISOString() };
  }

  @Get('workspaces')
  listWorkspaces() {
    return this.capturesService.listWorkspaces();
  }

  @Post('workspaces')
  createWorkspace(@Body() dto: CreateWorkspaceDto) {
    return this.capturesService.createWorkspace(dto);
  }

  @Get('captures')
  listCaptures(@Query('workspaceId') workspaceId?: string) {
    return this.capturesService.listCaptures(workspaceId);
  }

  @Get('captures/:id')
  getCapture(@Param('id') id: string) {
    return this.capturesService.getCapture(id);
  }

  @Get('captures/:id/image')
  getCaptureImage(@Param('id') id: string, @Res() res: Response) {
    const filePath = this.capturesService.getCaptureImagePath(id);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(filePath);
  }

  @Post('captures')
  createCapture(@Body() dto: CreateCaptureDto) {
    return this.capturesService.createCapture(dto);
  }

  @Put('captures/:id')
  updateCapture(@Param('id') id: string, @Body() dto: UpdateCaptureDto) {
    return this.capturesService.updateCapture(id, dto);
  }

  @Delete('captures/:id')
  deleteCapture(@Param('id') id: string) {
    return this.capturesService.deleteCapture(id);
  }

  @Post('captures/:id/ocr')
  extractText(@Param('id') id: string, @Body() body?: { lang?: string }) {
    return this.capturesService.extractTextFromCapture(id, body?.lang || 'spa+eng');
  }

  @Post('guides/export')
  @Header('Content-Type', 'text/html; charset=utf-8')
  exportGuide(@Body() dto: ExportGuideDto) {
    return this.capturesService.exportGuideHtml(dto);
  }

  @Post('guides/export/pdf')
  async exportGuidePdf(@Body() dto: ExportGuideDto, @Res() res: Response) {
    const buffer = await this.capturesService.exportGuidePdf(dto);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="guia-kaptura.pdf"');
    return res.send(buffer);
  }

  @Post('guides/export/docx')
  async exportGuideDocx(@Body() dto: ExportGuideDto, @Res() res: Response) {
    const buffer = await this.capturesService.exportGuideDocx(dto);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="guia-kaptura.docx"');
    return res.send(buffer);
  }
}

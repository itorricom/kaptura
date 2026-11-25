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

export interface DatabaseSchema {
  workspaces: Workspace[];
  captures: CaptureRecord[];
}

export interface CreateCaptureDto {
  imageDataUrl: string;
  title?: string;
  workspaceId?: string;
  width?: number;
  height?: number;
}

export interface UpdateCaptureDto {
  title?: string;
  workspaceId?: string;
  imageDataUrl?: string;
  width?: number;
  height?: number;
}

export interface CreateWorkspaceDto {
  name: string;
}

export interface ExportGuideDto {
  title: string;
  captureIds: string[];
}

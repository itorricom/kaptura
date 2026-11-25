/// <reference types="vite/client" />

export interface KapturaDesktopBridge {
  captureRegion: (workspaceId: string) => Promise<void>;
  captureFullscreen: (workspaceId: string) => Promise<void>;
  copyImageDataUrl: (dataUrl: string) => Promise<boolean>;
  onCaptureCreated: (callback: (captureId: string) => void) => () => void;
}

declare global {
  interface Window {
    kaptura?: KapturaDesktopBridge;
  }
}

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('kaptura', {
  captureRegion: (workspaceId: string) => ipcRenderer.invoke('kaptura:capture-region', workspaceId),
  captureFullscreen: (workspaceId: string) =>
    ipcRenderer.invoke('kaptura:capture-fullscreen', workspaceId),
  copyImageDataUrl: (dataUrl: string) => ipcRenderer.invoke('kaptura:copy-image', dataUrl),
  onCaptureCreated: (callback: (captureId: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, captureId: string) => callback(captureId);
    ipcRenderer.on('kaptura:capture-created', listener);
    return () => ipcRenderer.removeListener('kaptura:capture-created', listener);
  },
});

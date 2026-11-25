import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('kapturaOverlay', {
  onInit: (callback: (dataUrl: string) => void) => {
    ipcRenderer.on('overlay:init', (_event, dataUrl: string) => callback(dataUrl));
  },
  completeSelection: (rect: { x: number; y: number; width: number; height: number }) => {
    ipcRenderer.send('overlay:complete', rect);
  },
  cancel: () => {
    ipcRenderer.send('overlay:cancel');
  },
});

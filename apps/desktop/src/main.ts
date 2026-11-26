import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  NativeImage,
  screen,
  Tray,
} from 'electron';
import * as path from 'path';

const API_BASE = 'http://127.0.0.1:3456/api';
const WEB_DEV_URL = 'http://localhost:5173';

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

let pendingScreenImage: NativeImage | null = null;
let pendingScaleFactor = 1;
let pendingWorkspaceId = 'default';

function createTrayIcon(): NativeImage {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8" fill="#2563eb"/>
      <text x="16" y="22" text-anchor="middle" font-family="Segoe UI, Arial" font-size="19" font-weight="bold" fill="#ffffff">K</text>
    </svg>
  `.trim();
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl);
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    title: 'Kaptura',
    icon: createTrayIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL(WEB_DEV_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', '..', 'web', 'dist', 'index.html'));
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
}

function showMainWindow(): void {
  if (!mainWindow) {
    createMainWindow();
  }
  mainWindow?.show();
  mainWindow?.focus();
}

async function captureActiveDisplay(): Promise<{
  image: NativeImage;
  display: Electron.Display;
}> {
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { width, height } = display.size;
  const scaleFactor = display.scaleFactor || 1;

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(width * scaleFactor),
      height: Math.round(height * scaleFactor),
    },
  });

  const matched =
    sources.find((s) => s.display_id === String(display.id)) ?? sources[0];

  if (!matched) {
    throw new Error('No screen source available');
  }

  return { image: matched.thumbnail, display };
}

async function saveCaptureToBackend(
  image: NativeImage,
  workspaceId: string,
  titlePrefix: string,
): Promise<void> {
  clipboard.writeImage(image);

  const size = image.getSize();
  const imageDataUrl = image.toDataURL();

  const res = await fetch(`${API_BASE}/captures`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageDataUrl,
      workspaceId,
      title: `${titlePrefix} ${new Date().toLocaleTimeString()}`,
      width: size.width,
      height: size.height,
    }),
  });

  if (!res.ok) {
    console.error('[Kaptura Desktop] Failed to save capture:', await res.text());
    return;
  }

  const created = (await res.json()) as { id: string };
  showMainWindow();
  mainWindow?.webContents.send('kaptura:capture-created', created.id);
}

async function startFullscreenCapture(workspaceId = 'default'): Promise<void> {
  const wasVisible = mainWindow?.isVisible() ?? false;
  if (wasVisible) {
    mainWindow?.hide();
    await new Promise((r) => setTimeout(r, 180));
  }

  const { image } = await captureActiveDisplay();
  await saveCaptureToBackend(image, workspaceId, 'Pantalla');
}

async function startRegionCapture(workspaceId = 'default'): Promise<void> {
  if (overlayWindow) {
    overlayWindow.focus();
    return;
  }

  const wasVisible = mainWindow?.isVisible() ?? false;
  if (wasVisible) {
    mainWindow?.hide();
    await new Promise((r) => setTimeout(r, 180));
  }

  const { image, display } = await captureActiveDisplay();
  pendingScreenImage = image;
  pendingScaleFactor = display.scaleFactor || 1;
  pendingWorkspaceId = workspaceId;

  const { x, y, width, height } = display.bounds;

  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.loadFile(path.join(__dirname, '..', 'assets', 'overlay.html'));

  overlayWindow.webContents.once('did-finish-load', () => {
    overlayWindow?.webContents.send('overlay:init', image.toDataURL());
    overlayWindow?.focus();
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function closeOverlay(): void {
  if (overlayWindow) {
    overlayWindow.close();
    overlayWindow = null;
  }
}

function createTray(): void {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Kaptura — Captura de pantalla y guías');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Capturar región (Ctrl+Shift+S)',
      click: () => void startRegionCapture('default'),
    },
    {
      label: 'Capturar pantalla completa (Ctrl+Shift+F)',
      click: () => void startFullscreenCapture('default'),
    },
    { type: 'separator' },
    {
      label: 'Abrir Kaptura',
      click: () => showMainWindow(),
    },
    { type: 'separator' },
    {
      label: 'Salir',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => showMainWindow());
}

function registerShortcuts(): void {
  globalShortcut.register('CommandOrControl+Shift+S', () => {
    void startRegionCapture('default');
  });
  globalShortcut.register('CommandOrControl+Shift+F', () => {
    void startFullscreenCapture('default');
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('kaptura:capture-region', async (_event, workspaceId: string) => {
    await startRegionCapture(workspaceId || 'default');
  });

  ipcMain.handle('kaptura:capture-fullscreen', async (_event, workspaceId: string) => {
    await startFullscreenCapture(workspaceId || 'default');
  });

  ipcMain.handle('kaptura:copy-image', async (_event, dataUrl: string) => {
    const img = nativeImage.createFromDataURL(dataUrl);
    clipboard.writeImage(img);
    return true;
  });

  ipcMain.on(
    'overlay:complete',
    async (_event, rect: { x: number; y: number; width: number; height: number }) => {
      closeOverlay();
      if (!pendingScreenImage) return;

      const scale = pendingScaleFactor;
      const cropped = pendingScreenImage.crop({
        x: Math.max(0, Math.round(rect.x * scale)),
        y: Math.max(0, Math.round(rect.y * scale)),
        width: Math.max(1, Math.round(rect.width * scale)),
        height: Math.max(1, Math.round(rect.height * scale)),
      });

      pendingScreenImage = null;
      await saveCaptureToBackend(cropped, pendingWorkspaceId, 'Región');
    },
  );

  ipcMain.on('overlay:cancel', () => {
    pendingScreenImage = null;
    closeOverlay();
    showMainWindow();
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createMainWindow();
  createTray();
  registerShortcuts();
  registerIpcHandlers();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});

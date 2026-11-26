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

interface OverlaySession {
  win: BrowserWindow;
  image: NativeImage;
  display: Electron.Display;
}

let mainWindow: BrowserWindow | null = null;
const overlaySessions = new Map<number, OverlaySession>();
let tray: Tray | null = null;
let isQuitting = false;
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

async function captureAllDisplays(): Promise<
  Array<{ image: NativeImage; display: Electron.Display }>
> {
  const displays = screen.getAllDisplays();
  const maxWidth = Math.max(
    ...displays.map((d) => Math.round(d.size.width * (d.scaleFactor || 1))),
  );
  const maxHeight = Math.max(
    ...displays.map((d) => Math.round(d.size.height * (d.scaleFactor || 1))),
  );

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: maxWidth, height: maxHeight },
  });

  if (sources.length === 0) {
    throw new Error('No screen source available');
  }

  return displays.map((display, index) => {
    const matched =
      sources.find((s) => s.display_id === String(display.id)) ??
      sources[index] ??
      sources[0];
    return { image: matched.thumbnail, display };
  });
}

async function captureActiveDisplay(): Promise<{
  image: NativeImage;
  display: Electron.Display;
}> {
  const cursor = screen.getCursorScreenPoint();
  const activeDisplay = screen.getDisplayNearestPoint(cursor);
  const all = await captureAllDisplays();
  return all.find((item) => item.display.id === activeDisplay.id) ?? all[0];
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
  if (overlaySessions.size > 0) {
    const first = overlaySessions.values().next().value;
    first?.win.focus();
    return;
  }

  const wasVisible = mainWindow?.isVisible() ?? false;
  if (wasVisible) {
    mainWindow?.hide();
    await new Promise((r) => setTimeout(r, 180));
  }

  const captures = await captureAllDisplays();
  pendingWorkspaceId = workspaceId;

  const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

  for (const { image, display } of captures) {
    const { x, y, width, height } = display.bounds;

    const win = new BrowserWindow({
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

    // Enforce exact bounds on secondary displays with mixed DPI scaling
    win.setBounds(display.bounds);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.loadFile(path.join(__dirname, '..', 'assets', 'overlay.html'));

    const wcId = win.webContents.id;
    overlaySessions.set(wcId, { win, image, display });

    win.webContents.once('did-finish-load', () => {
      win.webContents.send('overlay:init', image.toDataURL());
      if (display.id === cursorDisplay.id) {
        win.focus();
      }
    });

    win.on('closed', () => {
      overlaySessions.delete(wcId);
    });
  }
}

function closeAllOverlays(): void {
  for (const session of Array.from(overlaySessions.values())) {
    if (!session.win.isDestroyed()) {
      session.win.close();
    }
  }
  overlaySessions.clear();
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
    async (event, rect: { x: number; y: number; width: number; height: number }) => {
      const session = overlaySessions.get(event.sender.id);
      closeAllOverlays();
      if (!session) return;

      const imgSize = session.image.getSize();
      const scaleX = imgSize.width / session.display.bounds.width;
      const scaleY = imgSize.height / session.display.bounds.height;

      const cropX = Math.max(0, Math.round(rect.x * scaleX));
      const cropY = Math.max(0, Math.round(rect.y * scaleY));
      const cropW = Math.min(imgSize.width - cropX, Math.max(1, Math.round(rect.width * scaleX)));
      const cropH = Math.min(imgSize.height - cropY, Math.max(1, Math.round(rect.height * scaleY)));

      const cropped = session.image.crop({
        x: cropX,
        y: cropY,
        width: cropW,
        height: cropH,
      });

      await saveCaptureToBackend(cropped, pendingWorkspaceId, 'Región');
    },
  );

  ipcMain.on('overlay:cancel', () => {
    closeAllOverlays();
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

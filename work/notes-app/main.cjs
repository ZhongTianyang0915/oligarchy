const { app, BrowserWindow, ipcMain, Menu, screen, session, shell, Tray, nativeImage, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createStore, replaceFile } = require('./storage.cjs');
const { fileHandlers } = require('./files.cjs');

const windowTitle = process.platform === 'win32' ? 'Oligarchy' : '寡政';
const iconPath = path.join(__dirname, 'renderer', 'app-icon.png');
const page = path.join(__dirname, 'renderer', 'index.html');
const pageUrl = pathToFileURL(page).href;
const testDataDirectory = process.env.NOTES_APP_DATA_DIR;
const trial = fs.existsSync(path.join(__dirname, 'trial-profile'));
const dataDirectory = testDataDirectory && path.isAbsolute(testDataDirectory)
  ? testDataDirectory
  : path.join(app.getPath('appData'), trial ? 'Siji-Trial' : 'Siji');
fs.mkdirSync(dataDirectory, { recursive: true });
app.setPath('userData', dataDirectory);
if (process.platform === 'win32') app.setAppUserModelId(trial ? 'Siji.Trial' : 'Siji.Desktop');
const store = createStore(dataDirectory);
const geometryFile = path.join(dataDirectory, 'window.json');
const minimumWidth = 560;
const minimumHeight = 400;
let window;
let closeAllowed = false;
let closeHandlerReady = false;
let closing = false;
let tray;
let quitRequested = false;
const files = fileHandlers(() => window, dataDirectory);

async function linuxLoginStart(enabled) {
  const file = path.join(app.getPath('appData'), 'autostart', 'guazheng.desktop');
  if (enabled === true) {
    const executable = process.execPath.replace(/%/g, '%%').replace(/[\\`"$]/g, value => '\\' + value);
    const command = ('"' + executable + '"').replace(/\\/g, '\\\\');
    await replaceFile(file, '[Desktop Entry]\nType=Application\nName=寡政\nExec=' + command + '\nTerminal=false\n');
  } else if (enabled === false) {
    await fs.promises.rm(file, { force: true });
  }
  return fs.existsSync(file);
}

function restoreGeometry() {
  try {
    const geometry = JSON.parse(fs.readFileSync(geometryFile, 'utf8'));
    const { x, y, width, height, maximized } = geometry;
    if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) return {};
    const { workArea } = screen.getDisplayMatching({ x, y, width, height });
    const fittedWidth = Math.max(minimumWidth, Math.min(width, workArea.width));
    const fittedHeight = Math.max(minimumHeight, Math.min(height, workArea.height));
    return {
      x: Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - fittedWidth)),
      y: Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - fittedHeight)),
      width: fittedWidth,
      height: fittedHeight,
      maximized: maximized === true,
    };
  } catch {
    return {};
  }
}

function isAppFrame(event) {
  return window && event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame && event.senderFrame?.url === pageUrl;
}

function createWindow() {
  const { maximized, ...bounds } = restoreGeometry();
  window = new BrowserWindow({
    title: windowTitle,
    width: 1120,
    height: 780,
    ...bounds,
    minWidth: minimumWidth,
    minHeight: minimumHeight,
    backgroundColor: '#17191d',
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (process.platform === 'win32') window.on('page-title-updated', event => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => { if (url !== pageUrl) event.preventDefault(); });
  window.webContents.on('will-frame-navigate', (event) => event.preventDefault());
  window.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) closeHandlerReady = false;
  });
  window.once('ready-to-show', () => {
    if (!tray || !process.argv.includes('--siji-start-in-tray')) {
      if (maximized) window.maximize();
      window.show();
    }
  });
  window.on('close', (event) => {
    if (closeAllowed) return;
    event.preventDefault();
    if (!closeHandlerReady || window.webContents.isCrashed()) {
      quitRequested = true;
      void closeWindow();
      return;
    }
    if (!closing) window.webContents.send('notes:close-request');
  });
  window.on('closed', () => { window = undefined; });
  void window.loadFile(page).catch((error) => {
    console.error('Unable to open the notes window:', error);
    void closeWindow();
  });
}

async function closeWindow() {
  if (closing || !window) return;
  closing = true;
  const geometry = { ...window.getNormalBounds(), maximized: window.isMaximized() };
  await store.flush();
  try {
    await replaceFile(geometryFile, JSON.stringify(geometry));
  } catch (error) {
    console.warn('Unable to save window geometry:', error);
  }
  closeAllowed = true;
  if (tray && !quitRequested) {
    window?.hide();
    closing = false;
    closeAllowed = false;
    window?.webContents.send('notes:close-complete');
    return;
  }
  window?.close();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitRequested = true; });

  ipcMain.handle('notes:load', async (event) => {
    if (!isAppFrame(event)) throw new Error('無法驗證筆記窗口。');
    const state = await store.load(true); await files.mirrorAssets(state?.assets); return state;
  });
  ipcMain.handle('notes:sync-account', (event, operation, value) => {
    if (!isAppFrame(event)) throw new Error('Invalid sync account source');
    const file = path.join(dataDirectory, 'sync-account.encrypted');
    if (operation === 'clear') { fs.rmSync(file, { force: true }); return null; }
    if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) throw new Error('Secure credential storage is unavailable.');
    if (operation === 'load') { if (!fs.existsSync(file)) return null; return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); }
    if (operation !== 'save' || !value || typeof value.project !== 'string' || typeof value.key !== 'string' || typeof value.id !== 'string' || typeof value.session?.refresh_token !== 'string') throw new Error('Invalid sync account');
    const encrypted = safeStorage.encryptString(JSON.stringify({ project: value.project, key: value.key, email: value.email, id: value.id, session: { refresh_token: value.session.refresh_token } }));
    const temporary = file + '.tmp'; fs.writeFileSync(temporary, encrypted); fs.renameSync(temporary, file); return true;
  });
  ipcMain.handle('notes:is-trial', (event) => isAppFrame(event) && trial);
  ipcMain.handle('notes:about', async (event, action) => {
    if (!isAppFrame(event)) return;
    if (action === 'version') return (process.platform === 'win32' ? 'Windows' : process.platform) + ' · ' + app.getVersion();
    if (action === 'latest') {
      const reply=await session.fromPartition('oligarchy-releases',{cache:false}).fetch(
        'https://api.github.com/repos/ZhongTianyang0915/oligarchy/releases/latest',
        {credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
      if(!reply.ok)throw Error('GitHub unavailable');
      return (await reply.json()).tag_name;
    }
    if (action === 'issues') return shell.openExternal('https://github.com/ZhongTianyang0915/oligarchy/issues/new');
    if (action === 'project' || action === 'releases') {
      const project = 'https://github.com/ZhongTianyang0915/oligarchy';
      return shell.openExternal(project + (action === 'releases' ? '/releases' : ''));
    }
  });
  ipcMain.handle('notes:sync-request', async (event, request) => {
    if (!isAppFrame(event)) throw new Error('無效的同步來源。');
    const { exchange } = await import('./renderer/sync.js');
    // Keep sync traffic separate from the editor session, which blocks network requests.
    const syncSession = session.fromPartition('guazheng-sync', { cache: false });
    return exchange(request, syncSession.fetch.bind(syncSession));
  });
  ipcMain.on('notes:reload', (event) => {
    if (isAppFrame(event)) window.webContents.reload();
  });
  ipcMain.handle('notes:login-start', (event, enabled) => {
    if (!isAppFrame(event) || testDataDirectory || process.defaultApp || trial) return null;
    if (process.platform === 'linux') return linuxLoginStart(enabled);
    if (process.platform !== 'win32') return null;
    const options = { path: process.execPath, args: ['--siji-start-in-tray'] };
    if (typeof enabled === 'boolean') app.setLoginItemSettings({ ...options, openAtLogin: enabled });
    return app.getLoginItemSettings(options).openAtLogin;
  });
  ipcMain.handle('notes:locale', (event, language) => {
    if (!isAppFrame(event) || !tray) return;
    const labels = { en: ['Open notes', 'Quit'], 'zh-CN': ['打开笔记', '退出'], 'zh-TW': ['打開筆記', '退出'] };
    const [open, quit] = labels[language] ?? labels['zh-TW'];
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: open, click: () => { window?.show(); window?.focus(); } },
      { label: quit, click: () => { quitRequested = true; window?.close(); } },
    ]));
  });
  ipcMain.handle('notes:save', async (event, state, reason) => {
    if (!isAppFrame(event) || closing) throw new Error('無法儲存筆記。');
    await files.mirrorAssets(state.assets); return store.save(state, reason);
  });
  ipcMain.on('notes:close-ready', (event) => {
    if (isAppFrame(event)) void closeWindow();
  });
  ipcMain.on('notes:close-handler-ready', (event) => {
    if (isAppFrame(event)) closeHandlerReady = true;
  });
  ipcMain.handle('notes:file', (event, action, value) => {
    if (!isAppFrame(event) || !Object.hasOwn(files, action)) throw new Error('無效的文件操作。');
    return files[action](value);
  });
  ipcMain.handle('notes:purge', async (event, unusedAssets) => {
    if (!isAppFrame(event) || !Array.isArray(unusedAssets) || unusedAssets.some((id) => !/^[a-f0-9]{64}$/.test(id))) {
      throw new Error('無效的清理請求。');
    }
    await store.refreshRecovery();
    await files.cleanCache(unusedAssets);
  });

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_request, callback) => callback({ cancel: true }),
    );
    createWindow();
    if (process.platform === 'win32' && (!testDataDirectory || process.env.NOTES_APP_TEST_TRAY === '1')) {
      try {
        tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 }));
        const show = () => { window?.restore(); window?.show(); window?.focus(); };
        tray.setToolTip(windowTitle);
        tray.on('click', show);
        tray.setContextMenu(Menu.buildFromTemplate([
          { label: '打開筆記', click: show },
          { label: '退出', click: () => { quitRequested = true; window?.close(); } },
        ]));
      } catch (error) { console.warn('Unable to create tray:', error.message); }
    }
  });
}

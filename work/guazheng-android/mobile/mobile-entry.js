import { exchange } from './sync.js';

const maxAssetBytes = 30 * 1024 * 1024;
const maxBackupBytes = 128 * 1024 * 1024;
const imageTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
let database;

async function syncFetch(url, options) {
  let response;
  try {
    response = await window.Capacitor.Plugins.CapacitorHttp.request({
      url,
      method: options.method,
      headers: options.headers,
      data: options.body === undefined ? undefined : JSON.parse(options.body),
      connectTimeout: 20000,
      readTimeout: 20000,
      disableRedirects: true,
    });
  } catch (error) {
    const reason = error?.message || '連線失敗';
    throw new Error('手機無法連線至 Supabase（' + reason + '）。');
  }
  return {
    ok: response.status >= 200 && response.status < 300,
    status: response.status,
    json: async () => response.data,
  };
}

function openDatabase() {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('guazheng-mobile', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('state', mode);
    const request = operation(transaction.objectStore('state'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('本機儲存失敗。'));
  });
}

function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    const complete = files => { input.remove(); resolve(files); };
    input.onchange = () => complete([...input.files]);
    input.oncancel = () => complete([]);
    document.body.append(input);
    input.click();
  });
}

function base64(bytes) {
  let text = '';
  for (let offset = 0; offset < bytes.length; offset += 0x4000) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + 0x4000));
  }
  return btoa(text);
}

async function assetFrom({ name, bytes }) {
  if (bytes.byteLength > maxAssetBytes) throw new Error('單個文件最多 30 MB。');
  const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  const safeName = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || '文件';
  return { id, name: safeName, mime: imageTypes[safeName.split('.').at(-1).toLowerCase()] ?? '', data: base64(new Uint8Array(bytes)) };
}

async function writeFile(name, blob, open = false) {
  const native = window.Capacitor?.Plugins?.OfflineFiles;
  if (native) {
    const data = base64(new Uint8Array(await blob.arrayBuffer()));
    const result = await native[open ? 'openFile' : 'saveFile']({
      name, data, mime: blob.type || 'application/octet-stream'
    });
    return result.saved;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

function validateBackup(state) {
  if (state?.schemaVersion !== 1 || !state.settings || !Array.isArray(state.notes) || !state.notes.length) {
    throw new Error('備份結構無效。');
  }
  const ids = new Set();
  for (const note of state.notes) {
    if (typeof note?.id !== 'string' || ids.has(note.id) || typeof note.title !== 'string' ||
        !['journal', 'note'].includes(note.type) || !Array.isArray(note.blocks) ||
        note.blocks.some(block => typeof block?.id !== 'string' || typeof block.html !== 'string' ||
          !['item', 'date', 'heading', 'paragraph'].includes(block.kind))) throw new Error('備份中的筆記無效。');
    ids.add(note.id);
  }
  if (state.tasks && (!Array.isArray(state.tasks) || state.tasks.some(task =>
    typeof task?.id !== 'string' || typeof task.title !== 'string' ||
    !['once', 'daily', 'period', 'routine'].includes(task.type)))) throw new Error('備份中的任務無效。');
}

async function unpackBackup(file) {
  if (file.size > maxBackupBytes) throw new Error('備份文件過大。');
  const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBackupBytes) { await reader.cancel(); throw new Error('備份文件過大。'); }
    chunks.push(value);
  }
  const backup = JSON.parse(await new Blob(chunks).text());
  if (backup.format !== 'siji-backup' || backup.version !== 1) throw new Error('不支持的備份格式。');
  validateBackup(backup.state);
  return backup.state;
}

async function file(action, value) {
  switch (action) {
    case 'fonts': return [];
    case 'pick': return Promise.all((await pickFiles({ multiple: true })).map(async file =>
      assetFrom({ name: file.name, bytes: await file.arrayBuffer() })));
    case 'assetFrom': return assetFrom(value);
    case 'open':
    case 'saveAsset': {
      const mime = value.mime || ({ pdf: 'application/pdf', txt: 'text/plain' })[value.name.split('.').at(-1).toLowerCase()];
      const bytes = Uint8Array.from(atob(value.data), character => character.charCodeAt(0));
      return writeFile(value.name, new Blob([bytes], { type: mime }), action === 'open');
    }
    case 'exportLedger':
      return writeFile('記帳.csv', new Blob(['\uFEFF', value], { type: 'text/csv;charset=utf-8' }));
    case 'exportData': {
      const raw = new Blob([JSON.stringify({ format: 'siji-backup', version: 1, state: value })]);
      if (raw.size > maxBackupBytes) throw new Error('備份資料超過 128 MB。');
      const packed = await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob();
      return writeFile('guazheng-backup.sijibak', packed);
    }
    case 'importData': {
      const [backup] = await pickFiles();
      return backup ? unpackBackup(backup) : null;
    }
    default: throw new Error('此功能目前適用於電腦版。');
  }
}

const mirroredAssets = new Set();
async function mirrorAttachments(state) {
  for (const asset of Object.values(state?.assets ?? {})) {
    if (mirroredAssets.has(asset.id)) continue;
    await window.Capacitor.Plugins.OfflineFiles.mirrorAttachment({ id: asset.id, name: asset.name, data: asset.data }); mirroredAssets.add(asset.id);
  }
}
let closeRequest, closeComplete;
window.notesAPI = {
  mobile: true,
  load: async () => { const state = await store('readonly', records => records.get('current')) ?? null; await mirrorAttachments(state); return state; },
  save: async state => { await mirrorAttachments(state); return store('readwrite', records => records.put(state, 'current')); },
  syncAccount: async (operation, value) => {
    const safe = value ? { project: value.project, key: value.key, id: value.id, email: value.email, session: { refresh_token: value.session.refresh_token } } : undefined;
    const result = await window.Capacitor.Plugins.OfflineFiles.syncAccount({ operation, value: safe }); return result.value ?? null;
  },
  syncRequest: request => exchange(request, syncFetch),
  isTrial: async () => true,
  reload: () => location.reload(),
  loginStart: async () => null,
  locale: async () => {},
  file,
  purge: async () => {},
  onCloseRequest: callback => { closeRequest = callback; },
  onCloseComplete: callback => { closeComplete = callback; },
  finishClose: async () => closeComplete?.(),
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) void closeRequest?.();
});
await import('./app.js');


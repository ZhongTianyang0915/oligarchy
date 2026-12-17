const fields = ['notes', 'keywords', 'bookmarks', 'tasks', 'taskBudgets', 'taskCategories',
  'taskLaneOrder', 'hiddenTaskLanes', 'taskHistory'];
const maps = new Set(['taskBudgets', 'taskHistory']);
// Older clients round-trip non-date keys in taskHistory without rendering them.
const ledgerKey = 'guazheng:ledger';
const appearanceKey = 'guazheng:appearance';
const keyed = { notes: 'id', blocks: 'id', keywords: 'word', bookmarks: 'id',
  tasks: 'id', taskCategories: 'id', entries: 'id', categories: 'id', shortcuts: 'id', wallets: 'id', folders: 'id',
  appearancePresets: 'id' };

export function snapshot(state) {
  const data = Object.fromEntries(fields.map(key => [key, state[key] ?? (maps.has(key) ? {} : [])]));
  data.notes = data.notes.map(({ position, folded, ...note }) => {
    if (note.deletedAt) delete note.alias;
    return note;
  });
  if (state.ledger) data.taskHistory = { ...data.taskHistory, [ledgerKey]: state.ledger };
  if (state.folders) data.taskHistory = { ...data.taskHistory, 'guazheng:folders': { folders: state.folders } };
  if (Array.isArray(state.settings?.appearancePresets)) {
    data.taskHistory = { ...data.taskHistory, [appearanceKey]: { appearancePresets: state.settings.appearancePresets } };
  }
  return JSON.parse(JSON.stringify(data));
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => equal(value, b[index]));
  return object(a) && object(b) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

export function mergeSnapshots(base, local, remote, preference) {
  const conflicts = [],details=[];
  function resolve(path,here,there) {
    const i=conflicts.length, label=path.join(' / ');
    conflicts.push(label);
    const text=path.at(-1)==='html' && typeof here==='string' && typeof there==='string';
    details.push({path:label,local:here,remote:there,text});
    const pick=Array.isArray(preference)?preference[i]:preference;
    if(text && pick==='both')return here+'<br>'+there;
    return pick==='remote'?there:here;
  }
  function merge(previous, here, there, path) {
    if (equal(here, there) || equal(there, previous)) return here;
    if (equal(here, previous)) return there;
    const field = path.at(-1);
    const key = Object.hasOwn(keyed, field) ? keyed[field] : null;
    if (key && [previous ?? [], here, there].every(Array.isArray) &&
        [...(previous ?? []), ...here, ...there].every(item => typeof item?.[key] === 'string')) {
      const index = list => new Map((list ?? []).map(item => [item[key], item]));
      const [old, left, right] = [previous, here, there].map(index);
      const items = new Map();
      for (const id of new Set([...left.keys(), ...right.keys()])) {
        const label = left.get(id)?.title ?? right.get(id)?.title ??
          (field === 'appearancePresets' ? left.get(id)?.name ?? right.get(id)?.name : undefined) ?? id;
        const item = merge(old.get(id), left.get(id), right.get(id), [...path, label]);
        if (item !== undefined) items.set(id, item);
      }
      const common = new Set([...old.keys()].filter(id => left.has(id) && right.has(id) && items.has(id)));
      const order = map => [...map.keys()].filter(id => common.has(id));
      const selected = merge(order(old), order(left), order(right), [...path, 'order']);
      const arrange = (ids, source) => {
        for (const [position, id] of source.entries()) {
          if (!items.has(id) || ids.includes(id)) continue;
          const previousId = source.slice(0, position).reverse().find(candidate => ids.includes(candidate));
          const nextId = source.slice(position + 1).find(candidate => ids.includes(candidate));
          const at = previousId !== undefined ? ids.indexOf(previousId) + 1 :
            nextId !== undefined ? ids.indexOf(nextId) : ids.length;
          ids.splice(at, 0, id);
        }
      };
      const ids = [...selected];
      arrange(ids, [...left.keys()]);
      arrange(ids, [...right.keys()]);
      return ids.map(id => items.get(id));
    }
    if (object(here) && object(there) && (here.direction === 'transfer' || there.direction === 'transfer')) {
      return resolve(path,here,there);
    }
    if (object(here) && object(there) && (previous === undefined || object(previous))) {
      const entries = [];
      for (const key of new Set([...Object.keys(here), ...Object.keys(there)])) {
        const value = merge(previous?.[key], here[key], there[key], [...path, key]);
        if (value !== undefined) entries.push([key, value]);
      }
      return Object.fromEntries(entries);
    }
    return resolve(path,here,there);
  }
  return { data: merge(base, local, remote, []), conflicts, details };
}

export function sameSnapshot(a, b) { return equal(a, b); }

export function validateSnapshot(data) {
  if (!object(data) || fields.some(key => maps.has(key) ? !object(data[key]) : !Array.isArray(data[key]))) {
    throw new Error('同步資料格式無效。');
  }
  if (data.notes.some(note => typeof note?.id !== 'string' || typeof note.title !== 'string' ||
      !['note', 'journal'].includes(note.type) || !Array.isArray(note.blocks) ||
      note.blocks.some(block => typeof block?.id !== 'string' || typeof block.html !== 'string' ||
        !['item', 'date', 'heading', 'paragraph'].includes(block.kind) ||
        !Number.isInteger(block.depth) || block.depth < 0 || block.depth > 1000)) ||
      data.tasks.some(task => typeof task?.id !== 'string' || typeof task.title !== 'string' ||
        !['once', 'daily', 'period', 'routine'].includes(task.type))) {
    throw new Error('同步資料格式無效。');
  }
  const folderData = data.taskHistory['guazheng:folders'];
  if (folderData !== undefined && (!object(folderData) || !Array.isArray(folderData.folders) || folderData.folders.some(folder => typeof folder?.id !== 'string' || typeof folder.title !== 'string'))) throw new Error('同步資料格式無效。');
  const appearance = data.taskHistory[appearanceKey];
  if (appearance !== undefined) {
    const presets = appearance?.appearancePresets;
    if (!object(appearance) || !Array.isArray(presets) || presets.some(preset =>
      !object(preset) || typeof preset.id !== 'string' || !preset.id ||
      typeof preset.name !== 'string' || !preset.name.trim() || preset.name.length > 60 ||
      !['dark', 'light', 'matrix'].includes(preset.mode) || typeof preset.font !== 'string' ||
      (preset.layout !== undefined && (!object(preset.layout) ||
        !['classic','standard','airy','minimal'].includes(preset.layout.style) || typeof preset.layout.showAdd !== 'boolean')) ||
      !object(preset.colors) || Object.entries(preset.colors).some(([key, color]) =>
        !['accent', 'bg', 'fg'].includes(key) || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) ||
      new Set(presets.map(preset => preset.id)).size !== presets.length) {
      throw new Error('同步資料格式無效。');
    }
  }
  const ledger = data.taskHistory[ledgerKey];
  if (ledger !== undefined) {
    const named = item => typeof item?.id === 'string' && typeof item.title === 'string';
    const priced = item => named(item) && typeof item.category === 'string' && Number.isSafeInteger(item.cents) &&
      (item.wallet === undefined || typeof item.wallet === 'string');
    const ordinary = item => priced(item) && item.cents > 0 && [undefined, 'income', 'expense'].includes(item.direction);
    const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date + 'T00:00:00Z'));
    if (!object(ledger) || (ledger.defaultWalletTitle !== undefined && typeof ledger.defaultWalletTitle !== 'string') ||
        (ledger.defaultWalletDeleted !== undefined && typeof ledger.defaultWalletDeleted !== 'boolean') ||
        (ledger.defaultWalletPinned !== undefined && typeof ledger.defaultWalletPinned !== 'boolean') ||
        (ledger.wallets !== undefined && (!Array.isArray(ledger.wallets) ||
          !ledger.wallets.every(item => named(item) && (item.deleted === undefined || typeof item.deleted === 'boolean') &&
            (item.pinned === undefined || typeof item.pinned === 'boolean')))) ||
        !Array.isArray(ledger.entries) || !Array.isArray(ledger.categories) ||
        !Array.isArray(ledger.shortcuts) || !ledger.categories.every(named) ||
        !ledger.shortcuts.every(item => ordinary(item) && [undefined, 'day', 'week', 'month'].includes(item.period)) ||
        !ledger.entries.every(item => (ordinary(item) || (priced(item) && item.direction === 'transfer' && item.cents > 0 && typeof item.wallet === 'string' && typeof item.toWallet === 'string' && item.wallet !== item.toWallet && item.from === item.to) || (priced(item) && item.direction === 'adjustment' && item.cents !== 0)) &&
          validDate(item.from) && validDate(item.to) && item.from <= item.to)) {
      throw new Error('同步記帳資料格式無效。');
    }
  }
  return data;
}

export function applySnapshot(state, data) {
  const positions = new Map(state.notes.map(note => [note.id, note]));
  Object.assign(state, structuredClone(data));
  unpackSyncData(state);
  for (const note of state.notes) {
    if (note.deletedAt) delete note.alias;
    const previous = positions.get(note.id);
    if (previous?.position) note.position = previous.position;
    if (previous?.folded) note.folded = previous.folded;
  }
  const journals = state.notes.filter(note => note.type === 'journal' && !note.deletedAt);
  if (!journals.some(note => note.id === state.currentJournalId)) state.currentJournalId = journals.at(-1)?.id;
}

export function unpackSyncData(state) {
  if (Object.hasOwn(state.taskHistory ?? {}, 'guazheng:folders')) { state.folders = state.taskHistory['guazheng:folders'].folders; delete state.taskHistory['guazheng:folders']; }
  if (Object.hasOwn(state.taskHistory ?? {}, appearanceKey)) {
    const appearance = state.taskHistory[appearanceKey];
    (state.settings ??= {}).appearancePresets = appearance.appearancePresets;
    delete state.taskHistory[appearanceKey];
  }
  if (!state.taskHistory || !Object.hasOwn(state.taskHistory, ledgerKey)) return;
  state.ledger = state.taskHistory[ledgerKey];
  delete state.taskHistory[ledgerKey];
}

export function syncProject(value) {
  const normalized = value.trim().replace(/\/$/, '').toLowerCase();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(normalized)) throw new Error('請輸入 Supabase 專案的 HTTPS URL。');
  return normalized;
}

export async function exchange(request, fetcher = fetch) {
  const origin = syncProject(request.project);
  if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(request.key)) throw new Error('請使用 Supabase publishable key。');
  const endpoints = {
    test: '/auth/v1/settings',
    login: '/auth/v1/token?grant_type=password',
    refresh: '/auth/v1/token?grant_type=refresh_token',
    read: '/rest/v1/guazheng_sync?select=revision,payload&limit=1',
    write: '/rest/v1/rpc/guazheng_sync_write'
  };
  if (!Object.hasOwn(endpoints, request.action)) throw new Error('無效的同步操作。');
  const get=request.action==='test'||request.action==='read';
  const response = await fetcher(origin + endpoints[request.action], {
    method: get ? 'GET' : 'POST',
    headers: {
      apikey: request.key,
      'Content-Type': 'application/json',
      ...(request.token ? { Authorization: 'Bearer ' + request.token } : {})
    },
    body: get ? undefined : JSON.stringify(request.body),
    redirect: 'error',
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('同步服務回應錯誤（HTTP ' + response.status + '）。');
  if(request.action==='test')return true;
  return response.json();
}

export async function reconcile({ read, write, local, base, choose, apply }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await read();
    if (!row && base) throw new Error('找不到先前的雲端資料。請檢查專案與帳號。');
    const before = await local();
    const remote = row ? validateSnapshot(row.payload) : snapshot({ notes: [] });
    let result = mergeSnapshots(base ?? snapshot({ notes: [] }), before, remote);
    if (result.conflicts.length) {
      const decision = await choose(result.conflicts,result.details);
      if (!decision) return false;
      if(Array.isArray(decision)&&(decision.length!==result.details.length||result.details.some(({text},i)=>!['local','remote',...(text?['both']:[])].includes(decision[i]))))return false;
      result = mergeSnapshots(base ?? snapshot({ notes: [] }), before, remote, decision);
    }
    validateSnapshot(result.data);
    if (!sameSnapshot(before, await local())) continue;
    if (!sameSnapshot(result.data, remote) && !await write(row?.revision ?? 0, result.data)) continue;
    const latest = await local();
    const final = mergeSnapshots(before, latest, result.data);
    if (final.conflicts.length) {
      throw new Error('同步期間有新的編輯。你的本機修改已保留，請再同步一次。');
    }
    await apply(final.data, result.data);
    return true;
  }
  throw new Error('同步期間資料持續變動，請再試一次。');
}

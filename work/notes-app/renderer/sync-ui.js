import { reconcile, syncProject } from './sync.js';
import { tr } from './i18n.js';

export function mountSync({ request, getSnapshot, getCheckpoint, persist, report }) {
  const $ = id => document.getElementById(id);
  const dialog = $('sync-dialog');
  const conflict = $('sync-conflict-dialog');
  const project = $('sync-project');
  const key = $('sync-key');
  const email = $('sync-email');
  const password = $('sync-password');
  const status = $('sync-status');
  const form = $('sync-form');
  const auto = $('sync-auto');
  const interval = 5 * 60 * 1000;
  let timer, lastSuccess = 0, paused = false, conflictWaiting = false;
  let account, busy = true;
  const vault = window.notesAPI?.syncAccount;
  async function rememberAccount() { if (vault && account) await vault('save', account); }
  auto.checked = localStorage.getItem('sync-auto') === '1';

  function updateControls() {
    for (const field of [project, key, email, password]) field.disabled = Boolean(account) || busy;
    $('sync-login').hidden = Boolean(account);
    $('sync-run').hidden = !account;
    $('sync-logout').hidden = !account;
    for (const control of [auto, $('sync-login'), $('sync-run'), $('sync-logout'), $('sync-close')]) control.disabled = busy;
  }

  function showStatus(message) {
    status.textContent = tr(message);
  }

  async function withBusy(action, onError = error => showStatus(error.message)) {
    if (busy) return;
    busy = true;
    updateControls();
    try { await action(); }
    catch (error) { onError(error); }
    finally {
      busy = false;
      updateControls();
    }
  }

  function scheduleAutomatic(delay) {
    if (!auto.checked || !account || paused) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      runAutomatic();
    }, delay);
  }

  function runAutomatic() {
    if (!auto.checked || !account || paused || navigator.onLine === false) return;
    if (document.hidden) { conflictWaiting = true; return; }
    if (busy) { scheduleAutomatic(1000); return; }
    const notify = dialog.open ? showStatus : report;
    void withBusy(() => synchronize(notify, true), error => {
      notify(error.message, true);
      scheduleAutomatic(interval);
    });
  }

  function onForeground() {
    if (document.hidden) return;
    if (conflictWaiting || Date.now() - lastSuccess >= interval) scheduleAutomatic(0);
  }

  async function send(action, body, token) {
    return request({ action, body, token, project: account.project, key: account.key });
  }

  function choose(paths) {
    return new Promise(resolve => {
      $('sync-conflict-details').textContent = paths.slice(0, 12).join('\n') +
        (paths.length > 12 ? '\n… (' + paths.length + ')' : '');
      conflict.returnValue = '';
      conflict.addEventListener('close', () => resolve(conflict.returnValue), { once: true });
      conflict.showModal();
    });
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (account) return;
    void withBusy(async () => {
      const origin = syncProject(project.value);
      const publicKey = key.value.trim();
      const secret = password.value;
      password.value = '';
      showStatus('正在登入…');
      const session = await request({ action: 'login', project: origin, key: publicKey,
        body: { email: email.value.trim(), password: secret } });
      const id = session.user?.id;
      if (typeof id !== 'string' || !session.access_token || !session.refresh_token) throw new Error('登入資料無效。');
      const checkpoint = getCheckpoint();
      if (checkpoint && (checkpoint.project !== origin || checkpoint.userId !== id)) {
        throw new Error('此存檔已連結另一個同步帳號。');
      }
      account = { project: origin, key: publicKey, email: email.value.trim(), id, session };
      await rememberAccount();
      localStorage.setItem('sync-email', account.email);
      localStorage.setItem('sync-project', origin);
      localStorage.setItem('sync-key', publicKey);
      showStatus('已登入，可開始同步。');
      scheduleAutomatic(0);
    });
  };

  async function synchronize(notify, automatic = false) {
    if (!automatic) {
      clearTimeout(timer);
      timer = undefined;
      paused = false;
    }
    const checkpoint = getCheckpoint();
    if (checkpoint && (checkpoint.project !== account.project || checkpoint.userId !== account.id)) throw new Error('此存檔已連結另一個同步帳號。');
    notify('正在同步…');
    const session = await send('refresh', { refresh_token: account.session.refresh_token });
    if (session.user?.id !== account.id || !session.access_token || !session.refresh_token) throw new Error('登入已失效，請重新登入。');
    account.session = session;
    await rememberAccount();
    const token = session.access_token;
    const synced = await reconcile({
      read: async () => (await send('read', undefined, token))[0],
      write: (expected, document) => send('write', { expected, document }, token),
      local: getSnapshot,
      base: getCheckpoint()?.data,
      choose: async paths => {
        if (automatic && document.hidden) { conflictWaiting = true; return ''; }
        paused = true;
        return choose(paths);
      },
      apply: (next, data) => persist(next, { project: account.project, userId: account.id, data })
    });
    if (synced) {
      lastSuccess = Date.now();
      paused = false;
      conflictWaiting = false;
      if (timer === undefined) scheduleAutomatic(interval);
    }
    notify(synced ? '同步完成。' : '同步已取消。');
  }

  auto.onchange = () => {
    localStorage.setItem('sync-auto', auto.checked ? '1' : '0');
    clearTimeout(timer);
    timer = undefined;
    if (auto.checked) scheduleAutomatic(0);
  };
  window.addEventListener('online', () => scheduleAutomatic(0));
  document.addEventListener('visibilitychange', onForeground);
  setInterval(onForeground, interval);

  $('sync-run').onclick = () => void withBusy(() => synchronize(showStatus));
  $('sync-logout').onclick = () => void withBusy(async () => {
    if (vault) await vault('clear');
    account = null;
    clearTimeout(timer);
    timer = undefined;
    lastSuccess = 0;
    paused = false;
    conflictWaiting = false;
    showStatus('已登出。');
    updateControls();
  });
  $('sync-close').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

  function open() {
    project.value = account?.project ?? localStorage.getItem('sync-project') ?? '';
    key.value = account?.key ?? localStorage.getItem('sync-key') ?? '';
    email.value = account?.email ?? localStorage.getItem('sync-email') ?? '';
    password.value = '';
    updateControls();
    dialog.showModal();
  }

  const ready = (async () => {
    try {
      const saved = vault ? await vault('load') : null;
      const checkpoint = getCheckpoint();
      if (saved && (!checkpoint || (saved.project === checkpoint.project && saved.id === checkpoint.userId))) account = saved;
    } catch (error) { showStatus(error.message); }
    finally { busy = false; updateControls(); if (dialog.open) { project.value = account?.project ?? localStorage.getItem('sync-project') ?? ''; key.value = account?.key ?? localStorage.getItem('sync-key') ?? ''; email.value = account?.email ?? localStorage.getItem('sync-email') ?? ''; } scheduleAutomatic(0); }
  })();
  return {
    ready,
    open,
    saved(hasChanges) {
      if (auto.checked && account && !paused && hasChanges()) scheduleAutomatic(10000);
    },
    run() {
      if (busy) return;
      if (!account) { open(); return; }
      void withBusy(() => synchronize(report), error => report(error.message, true));
    },
  };
}

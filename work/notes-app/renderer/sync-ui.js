import { reconcile, syncProject } from './sync.js';
import { say, preferences } from './experience.js';
import { el, control } from './tools.js';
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
  const badge = $('sync-state');
  let lastError = false;
  function updateBadge() {
    if (!badge) return;
    badge.hidden=false;
    const online=navigator.onLine!==false;
    const key=!account?'local':conflictWaiting||conflict.open||paused?'conflict':!online?'offline':busy?'busy':lastError?'error':lastSuccess?'ok':'ready';
    const messages={local:'僅本機',conflict:'同步衝突',offline:'離線',busy:'同步中',error:'同步失敗',ok:'已同步',ready:'已連結'};
    const date = lastSuccess ? new Date(lastSuccess) : null;
    badge.dataset.status=key;
    badge.textContent=tr(messages[key])+(key==='ok'?' '+date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',hour12:false}):'');
    badge.title=tr('裝置同步')+(date?' · '+tr('上次同步')+' '+date.toLocaleString():'');
    badge.onclick=()=>{ if(!dialog.open)open(); };
  }
  window.addEventListener('offline',updateBadge);
  window.addEventListener('online',updateBadge);
  const auto = $('sync-auto');
  const interval = 5 * 60 * 1000;
  let timer, lastSuccess = 0, paused = false, conflictWaiting = false;
  let account, busy = true;
  const vault = window.notesAPI?.syncAccount;
  async function rememberAccount() { if (vault && account) await vault('save', account); }
  auto.checked = localStorage.getItem('sync-auto') === '1';

  function updateControls() {
    updateBadge();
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
    catch (error) { lastError=true;onError(error); }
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

  form.querySelector('.sync-guide')?.remove();
  $('sync-probe')?.remove();
  const guide=el('details','','sync-guide');
  const steps=el('ol');
  for(const instruction of [
    say('在自己的 Supabase 專案執行專案內的 supabase-sync.sql。','在自己的 Supabase 项目执行 supabase-sync.sql。','Run supabase-sync.sql in your own Supabase project.'),
    say('貼上專案網址與 publishable key，測試驗證服務。請勿使用管理員金鑰。','粘贴项目网址和 publishable key，测试认证服务。切勿使用管理员密钥。','Enter the project URL and publishable key. Never use a secret key. Test the authentication service.'),
    say('先備份兩端，再用相同帳號登入並同步。附件保留在各裝置上。','先备份两端，再用同一账号登录并同步。附件保留在各设备上。','Back up both devices, then sign in with the same account and sync. Attachments stay on each device.')
  ])steps.append(el('li',instruction));
  guide.append(el('summary',say('設定步驟','设置步骤','Setup guide')),steps);
  const probe=control('sync-probe',say('測試連線','测试连接','Test connection'),async()=>{
    if(busy||probe.disabled)return;
    probe.disabled=true;
    status.textContent='…';
    try{
      const host=syncProject(project.value);
      await request({project:host,key:key.value.trim(),action:'test'});
      status.textContent=say('驗證服務可連線。尚未驗證登入或資料表。','认证服务可连接。尚未验证登录或数据表。','Auth service reached. Sign-in and database access have not been tested.');
    }catch(e){
      status.textContent=/https|publishable/i.test(e.message)&&!/net::/.test(e.message)?
        say('請確認專案網址和 publishable key 的格式。','请检查项目网址和 publishable key 的格式。','Check the URL and publishable key format.'):
        /401|403/.test(e.message)?say('金鑰遭拒，請檢查是否屬於此專案。','密钥被拒绝，请检查是否属于该项目。','Key rejected. Check that it belongs to this project.'):
        say('連線失敗。請檢查網路、網址或專案是否已暫停。','连接失败。请检查网络、网址或项目是否已暂停。','Connection failed. Check the network, project URL and whether the project is paused.');
    }finally{probe.disabled=false}
  });
  form.querySelector('.sync-fields').before(guide);
  status.before(probe);

  function choose(paths,details) {
    return new Promise(resolve => {
      const box=$('sync-conflict-details');
      box.replaceChildren();
      let apply=$('sync-choices');
      if(!apply){
        apply=el('button',say('套用逐項選擇','应用逐项选择','Apply choices'));
        apply.id='sync-choices';apply.value='separate';
        conflict.querySelector('.dialog-actions').append(apply);
      }
      const picks=[];
      const privateLedger=preferences.getItem('hide-amounts')==='1';
      function display(value,item) {
        if(value===undefined)return say('已刪除','已删除','Deleted');
        if(privateLedger&&item.path.includes('guazheng:ledger'))return '••••';
        if(item.text) {
          const template=el('template');template.innerHTML=value;
          for(const br of template.content.querySelectorAll('br'))br.replaceWith('\\n');
          return template.content.textContent||'—';
        }
        if(typeof value==='object')return JSON.stringify(value,null,2);
        if(item.path.endsWith(' / cents'))return (value/100).toFixed(2)+' '+(preferences.getItem('ledger-currency')||'CNY');
        return String(value);
      }
      for(const item of details){
        const group=el('section','','sync-pair');
        group.append(el('strong',item.path));
        const pick=el('select');
        pick.setAttribute('aria-label',item.path);
        pick.add(new Option(say('選擇保留版本','选择保留版本','Choose a version'),''));
        for(const [key,name] of [['local',say('本機','本机','This device')],['remote',say('雲端','云端','Cloud')]]){
          const column=el('div');column.append(el('small',name),el('p',display(item[key],item)));
          group.append(column);
          pick.add(new Option(name,key));
        }
        if(item.text)pick.add(new Option(say('兩者皆保留，換行並列','两者都保留，分行显示','Keep both on separate lines'),'both'));
        picks.push(pick);
        pick.onchange=()=>{apply.disabled=picks.some(p=>!p.value)};
        group.append(pick);box.append(group);
      }
      apply.disabled=true;
      for(const b of conflict.querySelectorAll('button[value=local],button[value=remote]')){
        b.textContent=b.value==='local'?say('全部用本機','全部用本机','All local'):say('全部用雲端','全部用云端','All cloud');
      }
      conflict.returnValue = '';
      conflict.addEventListener('close', () => {
        const result=conflict.returnValue==='separate'?picks.map(p=>p.value):conflict.returnValue;
        box.replaceChildren();resolve(result);
      }, { once: true });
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
      lastSuccess=Number(localStorage.getItem('last-sync-'+id))||0;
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
    updateBadge();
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
      choose: async (paths,details) => {
        if (automatic && document.hidden) { conflictWaiting = true; return ''; }
        paused = true;
        updateBadge();
        return choose(paths,details);
      },
      apply: (next, data) => persist(next, { project: account.project, userId: account.id, data })
    });
    if (synced) {
      lastSuccess = Date.now();
      lastError=false;
      localStorage.setItem('last-sync-'+account.id,String(lastSuccess));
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
    lastError=false;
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
      if(account)lastSuccess=Number(localStorage.getItem('last-sync-'+account.id))||0;
    } catch (error) { showStatus(error.message); }
    finally { busy = false; updateControls(); if (dialog.open) { project.value = account?.project ?? localStorage.getItem('sync-project') ?? ''; key.value = account?.key ?? localStorage.getItem('sync-key') ?? ''; email.value = account?.email ?? localStorage.getItem('sync-email') ?? ''; } scheduleAutomatic(0); }
  })();
  return {
    ready,
    busy:()=>busy,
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

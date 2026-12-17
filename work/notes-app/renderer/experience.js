import { locale } from './i18n.js';
import { createBlock } from './editor.js';
import { placeGroup } from './relations.js';

export const say = (tw, cn, en) => locale === 'en' ? en : locale === 'zh-CN' ? cn : tw;
const signal = 'oligarchy-next-view';
// Consume once. A reload or a fresh launch always returns to the real workspace.
export const mode = sessionStorage.getItem(signal);
sessionStorage.removeItem(signal);
export const demo = mode === 'demo' || mode === 'guide';
const scratch = new Map();
export const preferences = demo ? {
  getItem: key => scratch.get(key) ?? null,
  setItem: (key,value) => scratch.set(key,String(value)),
  removeItem: key => scratch.delete(key),
} : localStorage;
const $ = id => document.getElementById(id);
const node = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const unavailable = () => window.alert(say('請先離開示範模式，再使用檔案或同步功能。','请先退出演示模式，再使用文件或同步功能。','Exit the demo to use files or sync.'));
export const offline = { ready: Promise.resolve(), saved() {}, open: unavailable, run: unavailable };
export function demoAPI(real) {
  // Only expose window lifecycle actions. Demo data never reaches disk or a sync account.
  return {
    mobile: real.mobile, locale: real.locale, reload: real.reload, about: real.about,
    onCloseRequest: real.onCloseRequest, onCloseComplete: real.onCloseComplete, finishClose: real.finishClose,
    load: async () => null, save: async () => {}, purge: async () => {}, isTrial: async () => true,
    loginStart: async () => null, file: async action => {
      if (action === 'fonts') return [];
      unavailable();
      return null;
    },
  };
}
export function sample(state, createNote, date) {
  const journal = state.notes[0];
  const topic = createNote('note');
  topic.title = say('城市觀察','城市观察','City walks');
  topic.alias = say('街','街','walk');
  const line = (html, depth = 0) => createBlock('item', { html, depth, writtenAt: new Date().toISOString() });
  const linked = line(topic.alias + ' ' + say('沿著河岸找老街留下的痕跡','沿着河岸寻找老街留下的痕迹','Follow the river to trace the old town.'));
  journal.title = say('河岸散步日誌','河岸散步日记','Riverside journal');
  journal.blocks.splice(1, 1,
    line(say('週末散步計畫','周末散步计划','A weekend walk by the river')),
    line(say('從車站出發，沿河走到舊書店。','从车站出发，沿河走到旧书店。','Start at the station and walk to the secondhand bookshop.'), 1),
    line(say('帶相機、鉛筆和速寫本。','带上相机、铅笔和速写本。','Pack a camera, a pencil and a sketchbook.'), 1),
    linked,
    line(say('拍下石橋拱門和水面的倒影。','拍下石桥拱门和水面的倒影。','Photograph the stone arches and their reflections.'), 1),
    line(say('記下老市場攤販的故事。','记下老市场摊主的故事。','Collect stories from the market stalls.'), 1),
    line(say('回家後選三張照片，做一份散步地圖。','回家后选三张照片，做一份散步地图。','Choose three photos for a walking map.')),
    createBlock());
  placeGroup(journal, linked, { note: topic, marker: topic.alias });
  const books = createNote('note');
  books.title = say('閱讀清單','阅读清单','Reading list');
  books.blocks = [line(say('下次去書店找一本地方誌。','下次去书店找一本地方志。','Look for a local history book at the bookshop.'))];
  state.notes.push(topic, books);
  const id = () => crypto.randomUUID();
  state.tasks = [
    [0, say('查公車時刻表','查公交时刻表','Check the bus timetable'), 10],
    [0, say('幫相機充電','给相机充电','Charge the camera')],
    [0, say('畫出散步路線','画出散步路线','Sketch the route'), 20],
    [1, say('走訪河岸市集','逛河边集市','Visit the riverside market'), 60],
    [1, say('寄明信片','寄明信片','Mail a postcard')],
    [2, say('整理散步照片','整理散步照片','Sort the photos'), 30],
    [2, say('完成散步地圖','完成散步地图','Finish the walking map'), 45],
  ].map(([offset, title, minutes], order) => ({ id: id(), type: 'once', title, order, days: {}, date: date(offset),
    description: '', ...(minutes ? { minutes } : {}) }));
  state.taskBudgets = { [date(0)]:45, [date(1)]:90, [date(2)]:60 };
  const cash = 'default', card = id(), food = id(), travel = id(), day = date();
  const coffee = say('拿鐵','拿铁','Latte');
  const item = (title, cents, category = food, wallet = cash, direction = 'expense') => ({id:id(),title,cents,category,wallet,direction});
  state.ledger = {
    defaultWalletTitle: say('現金','现金','Cash'), defaultWalletPinned: true,
    wallets: [{ id: card, title: say('交通卡','交通卡','Transit card'), pinned:true }],
    categories: [{id:food,title:say('餐飲','餐饮','Food')},{id:travel,title:say('交通','交通','Transport')}],
    entries: [item(say('稿費','稿费','Writing fee'), 48000, '', cash, 'income'),
      item(say('交通卡起始餘額','交通卡初始余额','Opening balance'), 6000, '', card, 'adjustment'),
      item(say('公車','公交车','Bus'), 250, travel, card), item(say('三明治','三明治','Sandwich'), 1800),
      item(say('紅茶','红茶','Black tea'), 800)].map(e=>({...e,from:day,to:day})),
    shortcuts: [item(coffee, 1500), item(say('午餐','午餐','Lunch'),2200), item(say('地鐵','地铁','Metro'),400,travel,card)],
  };
  for(const [offset,title,cents,category,wallet] of [
    [-1,coffee,1500,food,cash],
    [-2,say('車票','车票','Train ticket'),3200,travel,cash],
    [-3,say('午餐','午餐','Lunch'),2200,food,cash],
    [-4,say('早餐','早餐','Breakfast'),900,food,cash],
    [-5,say('地鐵','地铁','Metro'),400,travel,card]
  ])state.ledger.entries.push({...item(title,cents,category,wallet),from:date(offset),to:date(offset)});
  return state;
}

const exitText = () => say('離開示範','退出演示','Exit demo');
export function experience({ api, save, show, getState, openNote }) {
  async function enter(which) {
    if (!demo && !await save()) return;
    sessionStorage.setItem(signal, which);
    api.reload();
  }
  const guided = say('新手教學','新手教程','Guided tour');
  const explore = say('體驗示範','体验演示','Explore the demo');
  function welcome() {
    const panel = $('welcome');
    panel.querySelector('h2').textContent = say('歡迎使用寡政','欢迎使用寡政','Welcome to Oligarchy');
    panel.querySelector('p').textContent = say('離線即可使用。示範與教學使用獨立的練習資料。','无需联网。演示和教程使用独立的练习数据。','Work offline without an account. The demo and tour use separate sample data.');
    for (const [key,title,detail] of [
      ['start', say('直接開始','直接开始','Start writing'),say('打開今天的日誌','打开今天的日记','Open today’s journal')],
      ['demo',explore,say('自由探索筆記、待辦和記帳','自由探索笔记、待办和记账','Try notes, tasks and accounts')],
      ['guide',guided,say('跟著提示練習三個板塊','跟着提示练习三个板块','Practice with step-by-step prompts')],
    ]) {
      const action = $('welcome-'+key);
      action.replaceChildren(node('strong',title), node('small',detail),node('span','›'));
      action.onclick = () => {
        panel.close();
        if (key === 'start') $('editor').querySelector('[contenteditable="true"]')?.focus();
        else void enter(key);
      };
    }
    panel.oncancel = () => panel.close();
    panel.showModal();
  }
  function controls(list, dialog) {
    for (const [key,label] of [['demo',explore],['guide',guided]]) {
      const b = node('button',label);
      b.type = 'button';
      b.id = 'help-'+key;
      b.onclick = () => { dialog.close(); if (demo) { if (key==='guide') tour(); else $('tutorial').hidden=true; } else void enter(key); };
      list.append(b);
    }
  }
  function tour() {
    const panel = $('tutorial');
    const alias = say('街','街','walk');
    const steps = [
      ['notes',say('寫下今天的見聞','写下今天的见闻','Write in your journal'),say('在最後一行輸入一句話，按 Enter 新增下一筆。','在最后一行输入一句话，按 Enter 新增下一条。','Type in the last row and press Enter to start a new entry.')],
      ['notes',say('把日誌內容收進專題','把日记内容归入专题','Link a journal entry to a topic'),say('輸入「街 河邊的咖啡館」，按 Enter。行首的「街」是「城市觀察」的簡稱。','输入「街 河边的咖啡馆」，按 Enter。行首的「街」是「城市观察」的简称。','Type “walk Riverside café” and press Enter. The word “walk” is the alias for City walks.')],
      ['topic',say('從兩處編輯同一筆內容','从两处编辑同一条内容','Edit from either view'),say('修改專題中的文字，再按「今天」查看日誌裡的變化。','修改专题中的文字，再按“今天”查看日记里的变化。','Edit a linked line here, then choose Today to see the change in your journal.')],
      ['tasks',say('完成一項待辦','完成一项待办','Complete a task'),say('勾選今天的一項待辦。一般任務的狀態會記入任務歷史，例行事項則另行管理。','勾选今天的一项待办。普通任务的状态会记入任务历史，日常例行任务单独管理。','Check off a task for today. Task history tracks regular tasks. Routines are tracked separately.')],
      ['ledger',say('試用快捷記帳','试用快捷记账','Try a quick entry'),say('按「拿鐵」記一筆支出，看看現金餘額如何變化。結束時會清除示範資料。','点“拿铁”记一笔支出，看看现金余额如何变化。结束时会清除演示数据。','Choose Latte to record an expense and watch your cash balance change. The sample data disappears when you finish.')],
    ];
    let index = 0;
    function render() {
      const [section, title, detail] = steps[index];
      show(section);
      if (section==='topic') {
        const topic = getState().notes.find(n=>!n.deletedAt && n.alias===alias);
        if (topic) openNote(topic);
      }
      const actions = node('div','');
      actions.className = 'dialog-actions';
      const back = node('button',say('上一步','上一步','Back'));
      back.disabled = !index;
      back.onclick = () => { index--; render(); };
      const next = node('button',index===steps.length-1 ? say('完成教學','完成教程','Finish tour') : say('下一步','下一步','Next'));
      next.id='tour-next';
      next.onclick = () => { if (++index===steps.length) api.reload(); else render(); };
      const stop = node('button',say('自由探索','自由探索','Explore freely'));
      stop.onclick = () => {panel.hidden=true;};
      actions.append(stop,back,next);
      panel.replaceChildren(node('small',guided+'  ·  '+(index+1)+' / '+steps.length),node('h2',title),node('p',detail),actions);
      panel.hidden = false;
      panel.scrollTop = 0;
    }
    render();
  }
  function mount() {
    if (demo) {
      for(const bar of document.querySelectorAll('header.app-bar')){
        const banner=node('div','');
        banner.className='demo-banner';
        const exit = node('button',exitText());
        exit.onclick = () => api.reload();
        banner.append(node('strong',say('示範模式 · 不儲存或同步','演示模式 · 不保存或同步','Demo · Changes stay here and are discarded on exit')),exit);
        bar.before(banner);
      }
      $('ui-language').disabled = true;
      $('settings-sync').disabled = true;
      if (mode === 'guide') tour();
    } else if (mode === 'welcome') welcome();
  }
  return { controls, mount, welcome };
}

import { locale, tr } from './i18n.js';
import { say, demo } from './experience.js';
import { blockText } from './editor.js';
import { locations } from './relations.js';
import { license, privacy, notices } from './terms.js';

const $ = id=>document.getElementById(id);
const node = (tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const btn = (title,run,id)=>{
  const b=node('button',title);
  b.type='button';
  if(id) b.id=id;
  b.onclick=run;
  return b;
};

export function markdown(notes) {
  const links = new Map(locations(notes).map(item=>[item.block.id,item.label]));
  const escape = value=>String(value).replace(/[\\*_\[\]<>~\x60]/g,'\\$&');
  function rich(raw) {
    const template=node('template');
    template.innerHTML=raw||'';
    function inline(el) {
      if(el.nodeType===3)return escape(el.textContent);
      if(el.nodeType!==1)return '';
      if(el.dataset.asset)return '['+escape(el.dataset.name||tr('附件'))+']';
      if(el.dataset.reference)return escape(links.get(el.dataset.reference)||el.textContent||tr('目標已刪除'));
      if(el.tagName==='BR')return '\n';
      const text=[...el.childNodes].map(inline).join('');
      const decor = {B:'**',STRONG:'**',I:'*',EM:'*',S:'~~',STRIKE:'~~',DEL:'~~'}[el.tagName];
      return decor ? decor+text+decor : text+(['DIV','P'].includes(el.tagName)?'\n':'');
    }
    return [...template.content.childNodes].map(inline).join('').trimEnd();
  }
  return notes.map(note=>{
    const order=new Map(locations([note]).map(item=>[item.block.id,item.path.split('.').at(-1)]));
    const out=['# '+escape(note.title),''];
    for(const block of note.blocks) {
      if(block.kind==='date') {out.push('','## '+block.date,'');continue}
      const text=rich(block.html);
      if(block.kind==='item') {
        const indent='    '.repeat(Math.max(0,Math.min(100,block.depth||0)));
        const num=order.get(block.id);
        if(num) out.push(indent+num+'. '+text.replaceAll('\n','  \n'+indent+'    '));
      } else if(block.kind==='heading')out.push('','#'.repeat(Math.min(6,(block.level||1)+1))+' '+text,'');
      else out.push('',text,'');
    }
    return out.join('\n').trimEnd();
  }).join('\n\n---\n\n')+'\n';
}

export function reviewImport(backup,current) {
  const panel=node('dialog');
  panel.id='review-import';
  panel.append(node('h2',tr('匯入前預覽')));
  const summary=node('table');
  const counts=s=>[(s.notes||[]).filter(n=>!n.deletedAt).length,s.tasks?.length||0,s.ledger?.entries?.length||0,Object.keys(s.assets||{}).length];
  const before=counts(current),after=counts(backup);
  const header=node('tr');
  for(const text of ['','目前資料','匯入後'])header.append(node('th',tr(text)));
  summary.append(header);
  ['日誌與筆記','待辦','帳目','附件'].forEach((name,i)=>{
    const row=node('tr');
    row.append(node('td',tr(name)),node('td',before[i]),node('td',after[i]));
    summary.append(row);
  });
  panel.append(summary,node('p',tr('匯入會取代目前資料。系統會先保留一份匯入前備份。')));
  const actions=node('div');
  actions.className='dialog-actions';
  actions.append(btn(tr('取消'),()=>panel.close('cancel')),btn(tr('備份並匯入'),()=>panel.close('apply'),'confirm-import'));
  panel.append(actions);
  document.body.append(panel);
  return new Promise(resolve=>{
    panel.onclose=()=>{panel.remove();resolve(panel.returnValue==='apply')};
    panel.showModal();
  });
}

function documentDialog(title,content) {
  const dialog=node('dialog');
  dialog.className='legal-dialog';
  const body=node('div',content);
  body.id='terms-content';
  dialog.append(node('h2',title),body,btn(tr('關閉'),()=>dialog.close()));
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}

function settings({data,api,chooseSettings,commands}) {
  const dialog=$('settings-dialog'),form=dialog.querySelector('form');
  const general=form.querySelector('.settings-general');
  const boxes=node('div'),nav=node('nav'),content=node('div');
  boxes.className='settings-layout';
  nav.className='settings-tabs';
  nav.setAttribute('aria-label',tr('設置'));
  content.className='settings-content';
  boxes.append(nav,content);
  general.before(boxes);
  const tabs=new Map();
  for(const [key,label] of [['general','一般'],['appearance','外觀'],['editing','編輯'],['sync','同步'],['data','資料管理'],['about','關於']]) {
    const section=node('section');
    section.id='options-'+key;
    section.append(node('h3',tr(label)));
    const button=btn(tr(label),()=>select(key),'options-tab-'+key);
    button.setAttribute('aria-controls',section.id);
    nav.append(button);
    content.append(section);
    tabs.set(key,{button,section});
  }
  function select(key) {
    for(const [name,{section,button}] of tabs){
      section.hidden=key!==name;
      button.setAttribute('aria-pressed', String(name===key));
    }
    content.scrollTop=0;
  }
  const page=name=>tabs.get(name).section;
  const basic=node('div'); basic.className='settings-general';
  basic.append($('ui-language').closest('label'),$('login-start').closest('label'));
  page('general').append(basic,btn(tr('命令面板')+'    Ctrl+Shift+P',()=>{ dialog.close(); commands(true); }),
    node('p',tr('全域搜尋')+'    Ctrl+K  ·  '+tr('專注模式')+'    F11'));
  page('appearance').append(general,$('matrix-colors'));
  const titles=[...form.querySelectorAll(':scope > h2')];
  const edit=page('editing');
  edit.append(titles[1],form.querySelector(':scope > p:not(#settings-error)'),$('indent-fields'),titles[2],$('heading-fields'));
  page('sync').append($('settings-sync'),node('p',tr('可選擇連結自己的 Supabase 專案。附件檔案只存於本機。')));
  const management=btn(tr('備份、還原與匯出'),()=>{dialog.close();data()});
  management.disabled=demo;
  page('data').append(management,node('p',tr('每天第一次變更前保留備份，最多七天。匯入前另保留一份。')));
  const privacyButton=()=>btn(tr('隱私權聲明'),()=>documentDialog(tr('隱私權聲明'),privacy[locale]));
  page('data').append(privacyButton());
  const legal=()=>btn(tr('授權條款與第三方聲明'),()=>documentDialog(tr('授權條款與第三方聲明'),license+'\n\n'+notices));
  page('about').append(node('p','Oligarchy · 寡政\n© 2026 ZhongTianyang0915'),$('settings-about'),legal(),privacyButton());
  $('about-license').after(legal(),privacyButton());
  form.addEventListener('invalid',e=>{ if(edit.contains(e.target)) select('editing'); },true);
  $('settings-save').addEventListener('click',()=>{if($('settings-error').textContent)select('editing')});
  select('general');
  chooseSettings(select);
}

export function mountWorkspace(ctx) {
  const {api,state,show,showNote,showFolder,showTask,showEntry,editor,chooseSettings} = ctx;
  const leave = btn(tr('離開專注模式')+' · F11',()=>focus(false),'leave-focus');
  document.body.append(leave);
  leave.hidden=true;
  function focus(value=!document.body.classList.contains('focus-mode')) {
    if (value) show('notes');
    document.body.classList.toggle('focus-mode',value);
    leave.hidden=!value;
  }
  const panel=node('dialog');
  panel.id='command-dialog';
  const header=node('header'), field=node('input'), results=node('div');
  field.id='command-query';
  field.autocomplete='off';
  field.setAttribute('role','combobox');
  field.setAttribute('aria-expanded','true');
  field.setAttribute('aria-controls','command-list');
  results.id='command-list';
  results.setAttribute('role','listbox');
  header.append(field,btn(tr('關閉'),()=>panel.close()));
  panel.append(header,results);
  document.body.append(panel);
  const bindings=[
    ['notes','today'],['notes','journal-date-jump'],['notes','new-journal'],['notes','new-note'],['notes','trash'],
    ['notes','find-toggle','Ctrl+F'],['notes','outline-toggle'],['notes','bookmarks-toggle'],['notes','add-pane'],
    ['notes','link-entry'],['notes','topic-alias'],['notes','topic-dates'],['notes','settings'],['notes','settings-sync'],
    ['notes','sync-now','Ctrl+S'],['notes','help-menu'],['notes','data-menu'],['notes','settings-about'],
    ['tasks','new-task'],['tasks','daily-task'],['tasks','task-today'],['tasks','new-routine'],['tasks','new-task-category'],
    ['tasks','task-dated-history'],['tasks','task-routine-archive'],['tasks','task-auto-sort'],['tasks','task-budget-batch'],
    ['ledger','ledger-new'],['ledger','ledger-transfer-new'],['ledger','ledger-adjust'],['ledger','ledger-manage-wallets'],
    ['ledger','ledger-manage-shortcuts'],['ledger','ledger-manage-categories'],['ledger','ledger-export'],['ledger','ledger-privacy']
  ];
  const sections={notes:tr('筆記'),tasks:tr('待辦'),ledger:tr('記帳')};
  const hints={today:'前往今天的日誌','ledger-adjust':'輸入實際餘額，由系統計算差額','ledger-transfer-new':'轉帳不影響總餘額','task-auto-sort':'依每日可用時間重新排程','data-menu':'備份、還原與匯出','sync-now':'立即同步','topic-dates':'按寫作日期篩選'};
  for(const [,id,shortcut] of bindings) {
    const b=$(id);
    if(!b)continue;
    const label=(hints[id] && tr(hints[id]))||b.title||b.getAttribute('aria-label')||b.textContent;
    if(shortcut)b.setAttribute('aria-keyshortcuts',shortcut.replace('Ctrl','Control'));
    b.title=label+(shortcut?' · '+shortcut:'');
  }
  for(const b of document.querySelectorAll('header.app-bar button,.toolbar button')) {
    if(!b.title)b.title=b.getAttribute('aria-label')||b.textContent;
  }
  const commandButton=btn(tr('命令面板'),()=>commands(true),'workspace-commands');
  const searchButton=btn(tr('全域搜尋'),()=>commands(false),'workspace-search');
  const focusButton=btn(tr('專注模式'),()=>focus(),'workspace-focus');
  commandButton.title=tr('命令面板')+' · Ctrl+Shift+P';
  searchButton.title=tr('全域搜尋')+' · Ctrl+K';
  focusButton.title=tr('專注模式')+' · F11';
  const menu=$('notes-tools-panel') || $('notes-more-panel');
  if(menu){
    const group=node('section');
    group.className='tool-group';
    group.append(node('strong',tr('工作區')),searchButton,commandButton,focusButton);
    menu.append(group);
  }
  settings({...ctx,commands});
  let items=[],index=0,mode=true,cache=[];
  function commands(isCommand) {
    if(panel.open)panel.close();
    mode=isCommand;
    field.value='';
    field.placeholder=tr(mode?'命令面板':'全域搜尋');
    field.setAttribute('aria-label',field.placeholder);
    panel.setAttribute('aria-label',field.placeholder);
    cache=[];
    const add=(name,detail,run,haystack='')=>cache.push({name,detail,run,haystack:(name+' '+detail+' '+haystack).toLocaleLowerCase()});
    if(mode) {
      add(tr('全域搜尋'),'Ctrl+K',()=>commands(false));
      add(tr('專注模式'),'F11',()=>focus());
      for(const [key,name] of Object.entries(sections))add(name,tr('工作區'),()=>show(key));
      for(const [key,id,shortcut] of bindings) {
        const b=$(id);
        if(!b||b.disabled||b.hidden||id==='add-pane'&&api.mobile&&!document.querySelector('link[href$="pico.css"]')) continue;
        const name=b.getAttribute('aria-label')||b.textContent.trim();
        add(name,sections[key]+(shortcut?' · '+shortcut:''),()=>{
          if (id==='settings-sync'||id==='settings-about'){b.click();return;}
          if (key!=='notes' || !$('task-panel').hidden || !$('ledger-panel').hidden)show(key);
          b.click();
        },b.title);
      }
      for(const key of ['appearance','editing','data']){
        add($('options-tab-'+key).textContent,tr('設置'),()=>{$('settings').click();ctx.select(key)});
      }
    } else {
      const s=state();
      for(const folder of s.folders||[])if(!folder.deleted)add(folder.title,tr('資料夾'),()=>showFolder(folder));
      for(const note of s.notes) {
        if(note.deletedAt)continue;
        add(note.title, tr(note.type==='journal'?'日誌':'筆記'),()=>showNote(note),note.alias||'');
        let date='';
        for(const block of note.blocks) {
          if(block.kind==='date')date=block.date;
          const text=blockText(block).trim();
          if(text)add(text,note.title+' '+date,()=>showNote(note,block),date);
        }
      }
      for(const task of s.tasks||[])add(task.title,tr('待辦')+' '+(task.date||task.start||''),()=>showTask(task),task.description||'');
      for(const item of s.ledger?.entries||[])add(item.title,tr('記帳')+' '+item.from,()=>showEntry(item));
    }
    render();
    panel.showModal();
    field.focus();
  }
  function highlight(i) {
    index=Math.max(0,Math.min(items.length-1,i));
    for (const [item,b] of [...results.querySelectorAll('button')].entries())b.setAttribute('aria-selected',String(item===index));
    const current=results.children[index];
    if(current) {
      field.setAttribute('aria-activedescendant',current.id);
      current.scrollIntoView({block:'nearest'});
    } else field.removeAttribute('aria-activedescendant');
  }
  function choose(i) {
    const selected=items[i];
    if(!selected)return;
    panel.close();
    selected.run();
  }
  function render(){
    const query=field.value.toLocaleLowerCase().trim().split(/\s+/);
    items=cache.filter(i=>query.every(word=>i.haystack.includes(word)));
    const phrase=field.value.trim().toLocaleLowerCase();
    if(phrase){
      const rank=item=>{
        const name=item.name.toLocaleLowerCase();
        return name===phrase ? 3 : name.startsWith(phrase) ? 2 : name.includes(phrase) ? 1 : 0;
      };
      items.sort((a,b)=>rank(b)-rank(a));
    }
    results.replaceChildren();
    for(const [i,item] of items.entries()) {
      const b=btn('',()=>choose(i),'command-'+i);
      b.setAttribute('role','option'); b.tabIndex=-1;
      b.append(node('span',item.name.length>120?item.name.slice(0,118)+'…':item.name),node('small',item.detail));
      results.append(b);
    }
    if(!items.length)results.append(node('span',tr('沒有匹配的條目')));
    highlight(0);
    results.scrollTop=0;
  }
  panel.addEventListener('close',()=>{if(!panel.open){cache=[];items=[];results.replaceChildren()}});
  field.oninput=render;
  field.onkeydown=e=>{
    if(e.isComposing || e.keyCode===229)return;
    if(e.key==='Enter'){e.preventDefault();choose(index)}
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();highlight(index+(e.key==='ArrowUp'?-1:1))}
  };
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||document.querySelector('dialog[open]'))return;
    const mod=e.ctrlKey||e.metaKey;
    const key=e.key.toLowerCase();
    if (key==='f11' || key==='escape' && !leave.hidden && !document.querySelector(':popover-open')) {
      e.preventDefault(); e.stopPropagation(); if(!e.repeat)focus(); return;
    }
    if(mod && ((key==='k'&&!e.shiftKey)||(key==='p'&&e.shiftKey))) {
      e.preventDefault();e.stopPropagation();if(!e.repeat)commands(key==='p');
    }
  },true);
}

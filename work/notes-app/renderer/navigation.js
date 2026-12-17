import { say, preferences } from './experience.js';

const $ = id => document.getElementById(id);
const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent:text });
const headerOf = root => root.querySelector(':scope > header.app-bar');

// Keep existing elements and listeners, including disabled states and keyboard shortcuts.
function tools(root, key, label, sections, overflow = []) {
  const bar = headerOf(root);
  const trigger = make('button','tools-trigger',label);
  trigger.type = 'button';
  trigger.id = key+'-tools';
  const panel = make('div','work-tools');
  panel.id = key+'-tools-panel';
  panel.popover = 'auto';
  panel.setAttribute('role','group');
  panel.setAttribute('aria-label',label);
  trigger.popoverTargetElement = panel;
  trigger.setAttribute('aria-controls',panel.id);
  const group = (title, items) => {
    const section = make('section','tool-group');
    section.append(make('strong','',title), ...items.map($));
    panel.append(section);
    return section;
  };
  const spare = group(say('常用操作','常用操作','Shortcuts'),[]);
  for (const [title,items] of sections) group(title,items);
  bar.append(trigger,panel);
  function position() {
    const rect = trigger.getBoundingClientRect();
    panel.style.left = Math.max(6, rect.right-panel.offsetWidth)+'px';
    panel.style.top = (rect.bottom+4)+'px';
    panel.style.maxHeight = Math.max(90,innerHeight-rect.bottom-12)+'px';
  }
  panel.addEventListener('toggle',()=>{
    const shown = panel.matches(':popover-open');
    trigger.setAttribute('aria-expanded',String(shown));
    if (shown) position();
  });
  panel.addEventListener('click',e=>{
    if(e.target.closest('button') && panel.matches(':popover-open')) panel.hidePopover();
  });
  // Preserve the tab order when the window or section zoom changes.
  const optional = overflow.map(id=>{
    const el=$(id), slot=document.createComment(id);
    el.before(slot);
    return {el,slot};
  });
  const choices=document.createElement('fieldset');
  choices.className='pin-settings';
  choices.append(make('legend','',label));
  for(const section of [...panel.children].slice(1)){
    for(const el of [...section.querySelectorAll('button[id]')]){
      if(!el.hidden) {
        const slot=document.createComment(el.id);
        el.before(slot);
        optional.push({el,slot,extra:true});
      }
    }
  }
  let previous = 0;
  const fit = () => {
    if (!bar.clientWidth || bar.clientWidth === previous) return;
    previous = bar.clientWidth;
    for(const {slot,el,extra,select} of optional) {
      if(extra && select?.value==='pin') trigger.before(el);
      else slot.after(el);
      if(!extra && select?.value==='menu') spare.append(el);
    }
    for(const value of ['auto','pin']) for(const {el,extra,slot,select} of optional) {
      if(bar.scrollWidth <= bar.clientWidth+1) break;
      if((select?.value||'auto')!==value||!bar.contains(el)||panel.contains(el))continue;
      if(extra)slot.after(el);else spare.append(el);
    }
    if(panel.matches(':popover-open')) position();
  };
  for(const item of optional) {
    const {el,extra}=item;
    if(el.tagName!=='BUTTON')continue;
    const name=el.title||el.getAttribute('aria-label')||el.textContent;
    const row=make('label','',name);
    const select=make('select','');
    const pref='toolbar-'+el.id;
    select.id='pin-'+el.id;
    select.add(new Option(say('預設','默认','Default'),'auto'));
    select.add(new Option(say('優先顯示','优先显示','Pin if space allows'),'pin'));
    select.add(new Option(say('收進選單','收入菜单','Menu only'),'menu'));
    select.value=preferences.getItem(pref)||'auto';
    select.onchange=()=>{preferences.setItem(pref,select.value);previous=0;fit();};
    item.select=select;
    row.append(select);
    choices.append(row);
  }
  document.addEventListener('workspace-options',()=>{
    $('toolbar-preferences').append(choices);
    previous=0;fit();
  });
  document.addEventListener('workspace-density',()=>{previous=0;fit()});
  new ResizeObserver(fit).observe(bar);
  document.fonts.ready.then(()=>{previous=0;fit();});
  return trigger;
}

function filterPanel(root,key,fields) {
  const bar=headerOf(root), panel=bar.nextElementSibling;
  const text=say('搜尋與篩選','搜索和筛选','Search & filter');
  const b=make('button','filters-toggle',text);
  b.type='button';
  b.id=key+'-filters';
  panel.id=key+'-filter-fields';
  panel.hidden=true;
  panel.classList.add('filter-fields');
  b.setAttribute('aria-controls',panel.id);
  b.setAttribute('aria-expanded','false');
  const toggle=()=>{
    panel.hidden=!panel.hidden;
    b.setAttribute('aria-expanded',String(!panel.hidden));
    if (!panel.hidden) $(fields[0]).focus();
    else b.focus();
  };
  b.onclick=toggle;
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault(); e.stopPropagation(); toggle();}});
  const mark=()=>{
    const active=fields.some(id=>$(id).value);
    b.classList.toggle('has-filter',active);
    b.title=active ? say('已套用篩選條件','已应用筛选条件','Filters applied') : text;
  };
  panel.addEventListener('input',mark);
  panel.addEventListener('change',mark);
  bar.append(b);
  return panel;
}

export function mountWorkspaceBars() {
  document.body.classList.add('wide-controls');
  const tasks=$('task-panel'), ledger=$('ledger-panel');
  tools(document.body, 'notes', say('更多','更多','More'),[
    [say('日誌與閱讀','日记与阅读','Journal & reading'),['new-journal','add-pane']],
    [say('檔案與備份','文件与备份','Files & backups'),['data-menu']],
  ],['bookmarks-toggle','help-menu','return-link','sync-now','settings','journal-date-jump']);

  const taskFilters=filterPanel(tasks,'task',['task-search','task-from','task-to','task-status-filter']);
  const taskBar=headerOf(tasks);
  taskBar.append($('task-remaining'));
  tools(tasks,'tasks',say('任務工具','任务工具','Task tools'),[
    [say('新增','新建','Create'),['daily-task','new-routine','new-task-category']],
    [say('規劃','计划','Planning'),['task-auto-sort','task-budget-batch']],
    [say('歷史紀錄','历史记录','History'),['task-dated-history','task-routine-archive']],
  ],['task-date','task-mode']);
  const back=make('button','history-back',say('返回待辦','返回待办','Back to tasks'));
  back.hidden=true;
  back.onclick=()=>taskBar.querySelector('.work-tools [aria-pressed=true]')?.click();
  $('new-task').after(back);
  new MutationObserver(()=>{ back.hidden=!taskBar.querySelector('.work-tools [aria-pressed=true]'); })
    .observe(taskBar,{subtree:true,attributes:true,attributeFilter:['aria-pressed']});
  const wide=matchMedia('(min-width: 1160px)');
  function remaining() {
    if(wide.matches) $('tasks-tools').before($('task-remaining'));
    else taskFilters.append($('task-remaining'));
  }
  wide.addEventListener('change',remaining);
  remaining();

  const filters=filterPanel(ledger,'ledger',['ledger-search','ledger-filter','ledger-wallet-filter','ledger-direction']);
  const balance=$('ledger-balance').parentElement;
  const strip=make('div','balance-strip');
  strip.append(balance,$('ledger-pinned-balances'));
  filters.before(strip);
  const range=make('span','ledger-period');
  const totals=$('ledger-totals'), pinned=$('ledger-pinned-balances');
  const summary=make('div','ledger-summary');
  summary.id='ledger-summary';
  summary.append(range,totals);
  const more=make('button','tools-trigger',say('收支摘要','收支摘要','Summary'));
  more.type='button';
  more.id='ledger-summary-toggle';
  more.setAttribute('aria-controls',summary.id);
  strip.append(summary,more);
  let expanded=false;
  function fitSummary() {
    if (!strip.clientWidth) return;
    more.hidden=true;
    summary.hidden=false;
    strip.append(summary);
    const narrow=strip.scrollWidth>strip.clientWidth+1;
    if (narrow) {
      strip.after(summary);
      summary.hidden=!expanded;
      more.hidden=false;
    }
    more.setAttribute('aria-expanded',String(!summary.hidden));
  }
  more.onclick=()=>{ expanded=!expanded; fitSummary(); };
  function updateSummary(){
    range.textContent=[$('ledger-from').value,$('ledger-to').value].filter(Boolean).join(' – ');
    fitSummary();
  }
  const resize=new ResizeObserver(fitSummary);
  resize.observe(strip);
  resize.observe(balance);
  const changes=new MutationObserver(updateSummary);
  changes.observe(totals,{childList:true});
  changes.observe(pinned,{childList:true});
  updateSummary();
  tools(ledger,'accounts',say('管理','管理','Manage'),[
    [say('記帳設定','记账设置','Account settings'),['ledger-manage-categories','ledger-manage-shortcuts']],
    [say('交易資料','交易数据','Transactions'),['ledger-export']],
  ],['ledger-manage-wallets','ledger-adjust','ledger-transfer-new']);
}

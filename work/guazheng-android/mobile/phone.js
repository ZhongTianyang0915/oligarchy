import { say } from './experience.js';

// Reuse the real controls. Filters, dates and form handlers survive folding and rotation.
export function mountPhone() {
  if (document.querySelector('link[href$="pico.css"]')) return;
  const $ = id => document.getElementById(id);
  const more = say('更多','更多','More');
  const filter = say('篩選','筛选','Filter');
  function wrap(parent, className, ...elements) {
    const box=document.createElement('div');
    box.className=className;
    parent.append(box);
    box.append(...elements);
    return box;
  }
  function shorten(id, text) {
    const b=$(id);
    b.title ||= b.textContent;
    b.setAttribute('aria-label',b.title);
    b.textContent=text;
    return b;
  }
  function configure(section, tail, main, extras) {
    const header = section.querySelector(':scope > header.app-bar');
    const nav = header.querySelector('nav');
    const top = wrap(header, 'phone-top');
    if (section === document.body) top.append($('sidebar-toggle'));
    top.append(nav,header.querySelector('.section-zoom'));
    if (tail) top.append($(tail));
    const row=wrap(header,'phone-actions',...main);
    const draws=[];
    const name=section.id||'notes';
    function close() {
      for (const [toggle,panel] of draws) {
        panel.hidden=true;
        toggle.setAttribute('aria-expanded','false');
      }
    }
    function disclosure(label, panel, key) {
      const b=document.createElement('button');
      b.type='button';
      b.id=name+'-'+key;
      panel.id=b.id+'-panel';
      b.textContent=label;
      b.setAttribute('aria-controls',panel.id);
      b.setAttribute('aria-expanded','false');
      b.onclick=()=>{
        const open=panel.hidden;
        close();
        panel.hidden=!open;
        b.setAttribute('aria-expanded',String(open));
      };
      row.append(b);
      draws.push([b,panel]);
      panel.hidden=true;
      panel.classList.add('phone-drawer');
      panel.addEventListener('click',e=>{
        if (key==='more' && e.target.closest('button')) close();
      });
      panel.addEventListener('keydown',e=>{if(e.key==='Escape'){close();b.focus();}});
      return b;
    }
    if(section!==document.body){
      const panel=header.nextElementSibling;
      const b=disclosure(filter,panel,'filter');
      const fields=[...panel.querySelectorAll('input:not([type=date]),select')];
      if (section.id==='task-panel') fields.push($('task-from'),$('task-to'));
      const defaults=fields.map(f=>f.value);
      const mark=()=>{ b.textContent=filter+(fields.some((f,i)=>f.value!==defaults[i])?' •':''); };
      panel.addEventListener('input',mark);
      panel.addEventListener('change',mark);
      if(section.id==='ledger-panel'){
        let init=false;
        new MutationObserver(()=>{
          if(!init && !section.hidden){fields.forEach((f,i)=>defaults[i]=f.value);init=true;}
        }).observe(section,{attributes:true,attributeFilter:['hidden']});
      }
    }
    const drawer=wrap(header,'phone-tools',...extras.map($));
    disclosure(more,drawer,'more');
    header.addEventListener('keydown',e=>{if(e.key==='Escape') close();});
    document.addEventListener('click',e=>{
      if (!header.contains(e.target) && !draws.some(([,p])=>p.contains(e.target)) || nav.contains(e.target)) close();
    },true);
  }
  configure(document.body,'today',[
    shorten('journal-date-jump',say('跳轉','跳转','Go to')),
    shorten('new-journal',say('新日誌','新日记','Journal +')),
    $('return-link'), $('sync-now')
  ],['bookmarks-toggle','settings','help-menu','data-menu']);
  configure($('task-panel'),null,[
    shorten('new-task',say('新增','新增','Add')),$('task-prev'),$('task-today'),$('task-next')
  ],['daily-task','task-date','task-mode','task-auto-sort','task-budget-batch','new-routine','task-dated-history','task-routine-archive','new-task-category']);
  const balance=$('ledger-balance').parentElement;
  configure($('ledger-panel'),'ledger-new',[
    shorten('ledger-transfer-new',say('轉帳','转账','Transfer')),
    $('ledger-manage-wallets'),$('ledger-adjust')
  ],['ledger-manage-categories','ledger-manage-shortcuts','ledger-export']);
  const ledgerHeader=$('ledger-panel').querySelector('header');
  wrap(ledgerHeader,'phone-balances',balance,$('ledger-pinned-balances'));
  document.body.classList.add('phone');
}

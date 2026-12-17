import { preferences, say } from './experience.js';
import {tr} from './i18n.js';

const $=id=>document.getElementById(id);
export function el(tag,text='',cls='') {
  return Object.assign(document.createElement(tag),{textContent:text,className:cls});
}
export function control(id,title,run) {
  return Object.assign(el('button',title),{type:'button',id,onclick:run});
}
export function sheet(id,title) {
  const d=el('dialog','','detail-sheet');
  d.id=id;
  const h=el('header');
  h.append(el('h2',title),control('',tr('關閉'),()=>d.close()));
  d.append(h);
  document.body.append(d);
  d.onclose=()=>d.remove();
  return d;
}

export function installTools({editor,active,links,go,api}) {
  const menu=$('notes-tools-panel')||$('notes-more-panel');
  const tools=menu.querySelector('.tool-group:last-child')||menu;
  const refs=el('aside','','references');
  refs.id='backlinks';
  const head=el('header'),content=el('div');
  const caption=say('反向連結','反向链接','Backlinks');
  const close=control('backlinks-close',tr('關閉'),()=>{refs.hidden=true});
  head.append(el('strong',caption),close);
  refs.append(head,content);
  refs.hidden=true;
  document.querySelector('.workspace').append(refs);
  function refreshRefs(){
    if(refs.hidden)return;
    const block=active();
    content.replaceChildren();
    if(!block){content.append(say('請先選取一個條目。','请先选择一个条目。','Select an entry first.'));return;}
    for(const {note,block:source,label} of links(block)){
      const b=control('',label,()=>{if(matchMedia('(max-width:760px)').matches)refs.hidden=true;go(note,source);refreshRefs()});
      const t=el('template');
      t.innerHTML=source.html||'';
      b.append(el('small',t.content.textContent.slice(0,110)));
      content.append(b);
    }
    if(!content.children.length)content.append(tr('此位置還沒有被引用。'));
  }
  const open=()=>{refs.hidden=false;refreshRefs()};
  tools.append(control('open-backlinks',caption,open));
  let timer;
  const schedule=()=>{if(!refs.hidden){clearTimeout(timer);timer=setTimeout(refreshRefs,80)}};
  for(const event of ['focusin','input','keyup'])$('editor').addEventListener(event,schedule);
  new MutationObserver(schedule).observe($('editor'),{childList:true});
  document.addEventListener('keydown',e=>{if(!refs.hidden&&e.key==='Escape'&&!document.querySelector('dialog[open]'))refs.hidden=true});
  const slash=say('輸入 / 開啟快速選單','输入 / 打开快捷菜单','Type / at the start of a line for shortcuts');
  const opt=el('input');
  opt.type='checkbox';opt.checked=preferences.getItem('slash')!=='off';
  opt.onchange=()=>preferences.setItem('slash',opt.checked?'on':'off');
  const tag=el('label');tag.append(opt,' '+slash);$('options-editing').prepend(tag);
  function shortcuts(target){
    if(!opt.checked||!target?.closest('#editor .editor-content')||document.querySelector('dialog[open]'))return;
    const blockId=target.closest('.editor-row')?.dataset.blockId;
    const d=sheet('insert-commands',say('快速插入','快捷插入','Insert & format'));
    function command(id,title,fn){
      const b=control(id,title,()=>{d.close();editor.focusBlock(blockId);fn()});
      d.append(b);
    }
    for(const [id,label] of [['link-entry',tr('插入引用')],['attach-entry',tr('插入附件')],['entry-options',tr('條目操作')]]){
      if(!$(id).disabled)command('slash-'+id,label,()=>$(id).click());
    }
    command('slash-bold',say('粗體','粗体','Bold'),()=>editor.format('bold'));
    command('slash-italic',say('斜體','斜体','Italic'),()=>editor.format('italic'));
    command('slash-backlinks',caption,open);
    command('slash-literal',say('輸入斜線 /','输入斜杠 /','Insert a literal /'),()=>document.execCommand('insertText',false,'/'));
    d.addEventListener('keydown',e=>{
      if(!['ArrowUp','ArrowDown'].includes(e.key))return;
      e.preventDefault();
      const rows=[...d.querySelectorAll(':scope > button')];
      rows[(rows.indexOf(document.activeElement)+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length].focus();
    });
    d.showModal();d.querySelector(':scope > button').focus();
  }
  // beforeinput also covers Android soft keyboards. Only intercept a plain slash on a blank line.
  $('editor').addEventListener('beforeinput',event=>{
    const line=event.target.closest('.editor-content');
    if(!opt.checked||event.isComposing||!event.cancelable||event.inputType!=='insertText'||event.data!=='/'||
       !line||line.textContent.trim()||line.querySelector('[data-asset],[data-reference],img')||!getSelection().isCollapsed)return;
    event.preventDefault();
    shortcuts(line);
  },true);
  const appearance=$('options-appearance');
  const preview=el('div','','type-preview');
  preview.append(el('strong',say('預覽','预览','Preview')),el('div','Aa  0123  ·  Oligarchy  日誌  笔记'),el('small',say('今天的計畫','今天的计划','Today’s plan')));
  const density=el('select');density.id='display-density';
  density.add(new Option(say('標準','标准','Standard'),'normal'));
  density.add(new Option(say('緊湊','紧凑','Compact'),'compact'));
  density.add(new Option(say('寬鬆','宽松','Comfortable'),'relaxed'));
  density.value=preferences.getItem('density')||'normal';
  const apply=()=>{document.documentElement.dataset.density=density.value};
  density.onchange=()=>{preferences.setItem('density',density.value);apply();document.dispatchEvent(new Event('workspace-density'))};
  apply();
  const row=el('label',say('介面密度','界面密度','Interface density'),'option-row');
  row.append(density);
  appearance.prepend(preview,row);
  if(document.body.classList.contains('wide-controls')){
    const details=el('details');
    details.id='toolbar-preferences';
    details.append(el('summary',say('自訂工具列','自定义工具栏','Customize toolbars')));
    $('options-general').append(details);
    document.dispatchEvent(new Event('workspace-options'));
  }
  for(const [group,key] of [['tasks','task-panel'],['accounts','ledger-panel']]){
    const box=$(group+'-tools-panel')||$(key+'-more-panel');
    const extra=el('section','','tool-group');
    for(const id of group==='tasks'?['task-hide-empty','task-triage']:['ledger-charts','ledger-unit']){
      if($(id))extra.append($(id));
    }
    box?.append(extra);
  }
  installProject(api);
}

function installProject(api) {
  const section=$('options-about'),status=el('p');
  status.role='status';
  const check=control('check-release',say('檢查更新','检查更新','Check for updates'),async()=>{
    check.disabled=true;status.textContent='…';
    try{
      const [label,tag]=await Promise.all([api.about('version'),api.about('latest')]);
      const local=String(label).match(/\d+\.\d+\.\d+/)?.[0];
      const latest=String(tag).match(api.mobile?/android-(\d+\.\d+\.\d+)/:/desktop-(\d+\.\d+\.\d+)/)?.[1];
      if(!latest||!local)throw Error();
      const compare=latest.split('.').map((part,i)=>Number(part)-Number(local.split('.')[i])).find(v=>v!==0);
      status.textContent=(compare>0?say('有可用更新','有可用更新','Update available'):say('已是最新版本','已是最新版本','Up to date'))+' · '+label+' / GitHub '+latest;
    }catch{
      status.textContent=say('無法檢查版本，請稍後重試或開啟發行頁。','无法检查版本，请稍后重试或打开发行页。','Could not check for updates. Try again or open Releases.');
    }finally{check.disabled=false}
  });
  const report=control('issue-report',say('回報問題','反馈问题','Report an issue'),async()=>{
    const d=sheet('issue-info',report.textContent);
    const info=el('textarea');
    info.rows=9;info.readOnly=true;
    info.value='Oligarchy · '+await api.about('version')+'\nUI · '+document.documentElement.lang+'\n\nSteps to reproduce\n1. \n\nExpected\n\nActual\n';
    d.append(el('p',say('複製範本並自行貼到 GitHub。請勿提供私人資料。','复制模板并自行粘贴到 GitHub。请勿提供私人数据。','Copy the template into GitHub. Leave out personal data.')),info,
      control('copy-issue',say('複製範本','复制模板','Copy template'),()=>{info.select();document.execCommand('copy')}),
      control('open-issue','GitHub Issues',()=>api.about('issues')));
    d.showModal();
  });
  section.append(check,status,control('see-releases',tr('版本與更新記錄'),()=>api.about('releases')),report);
}

export async function recoverOnStartup(api,previous) {
  const keys=await api.file('restoreLocal');
  if(previous)keys.unshift('previous');
  const d=sheet('recover-start',say('復原工作區','恢复工作区','Recover workspace'));
  d.querySelector('header button').remove();
  d.addEventListener('cancel',e=>e.preventDefault());
  const info=el('p',say('無法讀取目前資料。請選擇備份，確認後才會還原。損壞的資料會另存。','无法读取当前数据。请选择备份，确认后才会恢复。损坏的数据将另存。','Current data is unavailable. Choose and review a backup. Damaged data will be kept separately.'));
  const report=el('p');
  report.role='status';
  const list=el('div','','recovery-choices');
  const confirm=control('recover-confirm',say('還原選取的備份','恢复选中的备份','Restore selected backup'));
  confirm.disabled=true;
  d.append(info,list,report,confirm);
  return new Promise(resolve=>{
    let choice=null;
    const unavailable=()=>{report.textContent=say('無法讀取備份，請選其他版本。','无法读取备份，请选择其他版本。','Cannot read this backup. Choose another version.')};
    const lock=locked=>{for(const b of list.children)b.disabled=locked};
    function option(title,read){
      const b=control('',title,async()=>{
        lock(true);confirm.disabled=true;choice=null;
        for(const button of list.children)button.setAttribute('aria-pressed',String(button===b));
        try{
          const data=await read();
          if(!data){report.textContent='';return}
          const {syncCheckpoint,...clean}=data;
          if(!clean.notes?.length||clean.schemaVersion!==1)throw Error();
          report.textContent=[tr('日誌與筆記')+' '+clean.notes.length,tr('待辦')+' '+(clean.tasks?.length||0),tr('帳目')+' '+(clean.ledger?.entries?.length||0)].join(' · ');
          choice=clean;confirm.disabled=false;
        }catch{unavailable()}finally{lock(false)}
      });
      list.append(b);
    }
    for(const key of keys){
      const name=key.split('/').pop();
      option(name==='previous'?say('上次儲存的副本','上次保存的副本','Previous save'):name==='before-import'?tr('上次匯入前'):name,()=>api.file('readLocal',key));
    }
    option(tr('匯入三板塊備份'),()=>api.file('importData'));
    confirm.onclick=async()=>{
      if(!choice)return;
      lock(true);confirm.disabled=true;
      try{await api.save(choice,'recover');d.close();resolve(choice)}
      catch{unavailable();lock(false)}
    };
    d.showModal();
  });
}

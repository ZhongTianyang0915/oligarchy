import { say, demo } from './experience.js';

const choices = [
  ['classic', say('經典','经典','Classic'), say('保留原本的按鈕、欄框和側欄。','保留原有按钮、栏框和侧栏。','Keep the original panels and outlined buttons.')],
  ['standard', say('標準','标准','Standard'), say('常駐淡框與低對比按鈕。','常驻淡框和低对比度按钮。','Faint borders and softly shaded actions.')],
  ['airy', say('輕盈','轻盈','Airy'), say('側欄透明，滑鼠移入或鍵盤聚焦時才顯示欄框。','侧栏透明，鼠标移入或键盘聚焦时才显示边框。','Transparent sidebar. Outlines appear on hover or keyboard focus.')],
  ['minimal', say('極簡','极简','Minimal'), say('隱藏外框，只用短分隔線區分欄位。','隐藏外框，只用短分隔线区分栏目。','Separate columns with short lines and no outline.')]
];
const $ = id => document.getElementById(id);
const root = document.documentElement;

export function layoutOptions(value) {
  const style = choices.some(([key])=>key===value?.style) ? value.style : 'classic';
  return {style,showAdd:value?.showAdd !== false};
}

export function applyLayout(value) {
  const {style,showAdd} = layoutOptions(value);
  root.dataset.layout = style;
  root.classList.toggle('contextual-add',!showAdd);
  for(const input of document.querySelectorAll('.layout-options input'))input.checked=input.value===style;
  for(const output of document.querySelectorAll('.layout-caption'))output.textContent=choices.find(([key])=>key===style)[2];
  if ($('layout-add')) {
    $('layout-add').checked=showAdd;
    $('layout-add').closest('label').hidden=style==='classic';
  }
  if (!demo) sessionStorage.setItem('layout-preview',JSON.stringify({style,showAdd}));
}

export function previewLayout() {
  try {return layoutOptions(JSON.parse(sessionStorage.getItem('layout-preview')))}
  catch {return layoutOptions()}
}

export function mountLayouts(current, update) {
  function picker(scope) {
    const fieldset=document.createElement('fieldset');
    fieldset.className='layout-picker';
    const legend=document.createElement('legend');
    legend.textContent=say('介面樣式','界面样式','Interface style');
    const row=document.createElement('div');
    row.className='layout-options';
    const caption=document.createElement('div');
    caption.className='layout-caption';
    caption.setAttribute('aria-live','polite');
    for(const [key,name,description] of choices) {
      const label=document.createElement('label');
      label.dataset.choice=key;
      label.title=description;
      const radio=document.createElement('input');
      radio.type='radio';
      radio.name=scope+'-style';
      radio.id=scope+'-style-'+key;
      radio.value=key;
      radio.onchange=()=>{if(radio.checked)update({...layoutOptions(current()),style:key})};
      const tile=document.createElement('div');
      tile.setAttribute('aria-hidden','true');
      tile.className='layout-sample';
      for(let i=0;i<2;i++) {
        const pane=document.createElement('div');
        pane.append(document.createElement('i'),document.createElement('i'),document.createElement('i'));
        tile.append(pane);
      }
      const text=document.createElement('div');
      text.textContent=name;
      label.append(radio,tile,text);
      row.append(label);
    }
    fieldset.append(legend,row,caption);
    return fieldset;
  }
  const controls=picker('layout');
  const toggle=document.createElement('label');
  toggle.className='layout-add-label';
  const box=document.createElement('input');
  box.id='layout-add';
  box.type='checkbox';
  box.onchange=()=>update({...layoutOptions(current()),showAdd:box.checked});
  toggle.append(box,say('常駐顯示「新增任務」','始终显示“添加任务”','Always show Add task'));
  controls.append(toggle);
  $('options-appearance').prepend(controls);
  if($('welcome').open)$('welcome-start').before(picker('welcome'));
  applyLayout(current());
}

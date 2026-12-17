import { preferences } from './experience.js';
import { tr } from './i18n.js';
export function mountSectionZoom() {
  const current = () => !document.getElementById('task-panel').hidden ? 'tasks' : !document.getElementById('ledger-panel').hidden ? 'ledger' : 'notes';
  const controls = [];
  let last;
  const load = section => { const value = Number(preferences.getItem('guazheng-zoom-' + section) ?? preferences.getItem('guazheng-window-zoom')); return value >= 50 && value <= 200 ? value : 100; };
  function apply(value, save = false) {
    const section = current(); value = Math.max(50, Math.min(200, value));
    if (save) preferences.setItem('guazheng-zoom-' + section, value);
    if (last !== section + value) {
      if (window.notesAPI?.zoom) window.notesAPI.zoom(value);
      else { document.body.style.zoom = value / 100; document.body.style.height = 'calc(100dvh / ' + value / 100 + ')'; }
      last = section + value;
    }
    controls.forEach(control => { control.textContent = value + '%'; });
  }
  for (const nav of document.querySelectorAll('.main-navigation')) {
    const group = document.createElement('span'); group.className = 'section-zoom';
    const minus = document.createElement('button'), reset = document.createElement('button'), plus = document.createElement('button');
    for (const button of [minus, reset, plus]) button.type = 'button';
    minus.textContent = '−'; plus.textContent = '+';
    minus.setAttribute('aria-label', tr('縮小')); plus.setAttribute('aria-label', tr('放大')); reset.title = tr('重設縮放');
    minus.onclick = () => apply(load(current()) - 10, true); plus.onclick = () => apply(load(current()) + 10, true); reset.onclick = () => apply(100, true);
    controls.push(reset); group.append(minus, reset, plus); nav.after(group);
  }
  window.addEventListener('wheel', event => { if (!event.ctrlKey || !event.deltaY) return; event.preventDefault(); apply(load(current()) - Math.sign(event.deltaY) * 10, true); }, { capture: true, passive: false });
  window.addEventListener('keydown', event => { if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return; if (!['0', '+', '=', '-', '_'].includes(event.key)) return; event.preventDefault(); apply(event.key === '0' ? 100 : load(current()) + (['-', '_'].includes(event.key) ? -10 : 10), true); }, true);
  const observer = new MutationObserver(() => apply(load(current())));
  for (const id of ['task-panel', 'ledger-panel']) observer.observe(document.getElementById(id), { attributes: true, attributeFilter: ['hidden'] });
  apply(load(current()));
}

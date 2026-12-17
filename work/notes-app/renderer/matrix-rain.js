import { preferences } from './experience.js';
import { tr } from './i18n.js';

const symbols = '0123456789ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ+/<>:';
const glyph = () => symbols[Math.floor(Math.random() * symbols.length)];

function mountMatrixRain(workspace) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return;
  canvas.className = 'matrix-rain';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  workspace.prepend(canvas);
  const root = document.documentElement;
  const overlays = ['task-panel', 'ledger-panel'].map(id => document.getElementById(id));
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const settings = document.getElementById('matrix-colors');
  const controls = document.createElement('div');
  controls.className = 'matrix-rain-settings';
  const enabledInput = document.createElement('input');
  enabledInput.type = 'checkbox';
  enabledInput.checked = preferences.getItem('matrix-rain-enabled') !== '0';
  const enabledLabel = document.createElement('label');
  enabledLabel.append(enabledInput, ' ' + tr('顯示 Matrix 字元雨'));
  const density = document.createElement('input');
  density.type = 'range';
  density.min = '1';
  density.max = '5';
  density.value = /^[1-5]$/.test(preferences.getItem('matrix-rain-density')) ? preferences.getItem('matrix-rain-density') : '4';
  density.disabled = !enabledInput.checked;
  const densityLabel = document.createElement('label');
  const densityValue = document.createElement('output');
  densityValue.value = density.value;
  densityValue.setAttribute('aria-hidden', 'true');
  densityLabel.append(tr('字元雨密度') + ' ', density, densityValue);
  controls.append(enabledLabel, densityLabel);
  settings.append(controls);
  let width = 0, height = 0, columns = [], timer, last;

  function resize() {
    if (canvas.hidden) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.font = '15px "Fusion Pixel 12px Mono zh-Hant", Consolas, monospace';
    const level = density.valueAsNumber;
    const gap = 39 - 5 * level + (width >= 900 ? 0 : 4);
    columns = Array.from({ length: Math.ceil(width / gap) }, (_, index) => ({
      x: index * gap + 6,
      y: Math.random() * (height + 250) - 150,
      speed: 44 + Math.random() * 110,
      tail: Array.from({ length: 7 + level + Math.floor(Math.random() * 10) }, glyph),
    }));
  }

  function draw() {
    const now = performance.now();
    const elapsed = Math.min((now - last) / 1000, 0.1);
    last = now;
    context.clearRect(0, 0, width, height);
    for (const column of columns) {
      column.y += elapsed * column.speed;
      if (column.y - column.tail.length * 17 > height) column.y = -20 - Math.random() * 220;
      if (Math.random() < 0.22) column.tail[Math.floor(Math.random() * column.tail.length)] = glyph();
      const edge = Math.abs(column.x / Math.max(width, 1) - 0.5);
      const opacity = 0.045 + edge * 0.14;
      for (const [index, symbol] of column.tail.entries()) {
        const y = column.y - index * 17;
        if (y < -17 || y > height + 17) continue;
        context.globalAlpha = opacity * (1 - index / column.tail.length) ** 1.65;
        context.fillStyle = index === 0 ? '#a9ebba' : '#38d363';
        context.fillText(symbol, column.x, y);
      }
    }
  }

  function update() {
    const host = overlays.find(panel => !panel.hidden) || workspace;
    if (canvas.parentElement !== host) {
      host.prepend(canvas);
      if (!canvas.hidden) resize();
    }
    const enabled = enabledInput.checked && root.dataset.theme === 'matrix' && !document.hidden && !motion.matches;
    if (enabled === !canvas.hidden) return;
    canvas.hidden = !enabled;
    if (enabled) {
      resize();
      last = performance.now();
      draw();
      timer = setInterval(draw, 50);
    } else clearInterval(timer);
  }
  const observer = new MutationObserver(update);
  observer.observe(root, { attributeFilter: ['data-theme'] });
  for (const panel of overlays) observer.observe(panel, { attributeFilter: ['hidden'] });
  new ResizeObserver(resize).observe(canvas);
  document.addEventListener('visibilitychange', update);
  motion.addEventListener('change', update);
  enabledInput.onchange = () => {
    preferences.setItem('matrix-rain-enabled', enabledInput.checked ? '1' : '0');
    density.disabled = !enabledInput.checked;
    update();
  };
  density.oninput = () => {
    preferences.setItem('matrix-rain-density', density.value);
    densityValue.value = density.value;
    resize();
  };
  update();
}

if (window.notesAPI && !window.notesAPI.mobile) mountMatrixRain(document.querySelector('.workspace'));

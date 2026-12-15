import { locations, subtree } from './relations.js';

export function captureGroup(note, root) {
  const index = note.blocks.indexOf(root);
  const blocks = subtree(note, root);
  let parent;
  if (root.depth) {
    for (let i = index - 1; i >= 0 && note.blocks[i].kind === 'item'; i--) {
      if (note.blocks[i].depth < root.depth) { parent = note.blocks[i].id; break; }
    }
  }
  return { noteId: note.id, index, parent, before: note.blocks[index + blocks.length]?.id,
    after: note.blocks[index - 1]?.id, blocks: structuredClone(blocks) };
}

export function insertGroup(note, placement) {
  const parent = note.blocks.find((block) => block.id === placement.parent);
  if (placement.parent && !parent) return false;
  const start = parent ? note.blocks.indexOf(parent) + 1 : 0;
  const end = parent ? start + subtree(note, parent).length - 1 : note.blocks.length;
  const before = note.blocks.findIndex((block) => block.id === placement.before);
  const after = note.blocks.findIndex((block) => block.id === placement.after);
  const index = before >= 0 ? before : after >= 0 ? after + 1 : placement.index;
  const depth = parent ? parent.depth + 1 : placement.blocks[0].depth;
  const delta = depth - placement.blocks[0].depth;
  note.blocks.splice(Math.max(start, Math.min(end, index)), 0,
    ...placement.blocks.map((block) => ({ ...block, depth: block.depth + delta })));
  return true;
}

export function usedAssets(state) {
  const used = new Set((state.fonts ?? []).map((font) => font.id));
  const scan = (value) => {
    for (const match of value.matchAll(/data-asset=(?:\\?")([a-f0-9]{64})/g)) used.add(match[1]);
  };
  for (const note of state.notes) for (const block of note.blocks) scan(block.html);
  for (const note of state.notes) for (const placement of note.removedPlacements ?? []) for (const block of placement.blocks) scan(block.html);
  for (const entries of Object.values(state.history ?? {})) for (const version of entries) scan(version.data);
  return used;
}

export async function downloadDocument(state, note, file) {
  const ownNumbers = new Map(locations([note]).map(({ block, path }) => [block.id, path.split('.').at(-1)]));
  const references = new Map(locations(state.notes.filter((item) => !item.deletedAt)).map(({ block, label }) => [block.id, label]));
  const attachments = new Map();
  const paragraphs = note.blocks.map((block) => {
    const fragments = [];
    const level = block.kind === 'date' ? 2 : block.level || (block.kind === 'heading' ? 1 : 0);
    const size = block.kind === 'date' ? state.settings.headingSizes?.date ?? 21 :
      level ? state.settings.headingSizes?.[level] ?? [0, 27, 23, 20, 18, 16, 15][level] : undefined;
    const baseline = { bold: Boolean(level), size };
    const template = document.createElement('template');
    template.innerHTML = block.html;
    const walk = (node, style) => {
      if (node.nodeType === Node.TEXT_NODE) {
        fragments.push({ ...style, text: node.textContent });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.dataset.reference) {
        fragments.push({ ...style, text: references.get(node.dataset.reference) ?? '目標已刪除' });
        return;
      }
      if (node.dataset.asset) {
        const asset = state.assets?.[node.dataset.asset];
        const name = node.dataset.name || asset?.name || '附件';
        if (asset) {
          const item = { ...asset, name };
          if (asset.mime) fragments.push({ image: item });
          else {
            attachments.set(asset.id + ':' + name, item);
            fragments.push({ ...style, text: name });
          }
        } else fragments.push({ ...style, text: name });
        return;
      }
      if (node.tagName === 'BR') {
        fragments.push({ text: '\n' });
        return;
      }
      const css = node.style;
      const rgb = css.color.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
      const next = {
        ...style,
        bold: style.bold || /^(B|STRONG)$/.test(node.tagName) || /bold|[6-9]00/.test(css.fontWeight),
        italic: style.italic || /^(I|EM)$/.test(node.tagName) || css.fontStyle === 'italic',
        underline: style.underline || node.tagName === 'U' || css.textDecoration.includes('underline'),
        strike: style.strike || /^(S|STRIKE)$/.test(node.tagName) || css.textDecoration.includes('line-through'),
        color: rgb ? rgb.slice(1).map((channel) => Number(channel).toString(16).padStart(2, '0')).join('') : style.color,
        font: css.fontFamily ? css.fontFamily.split(',')[0].replace(/['"]/g, '') : style.font,
        size: parseFloat(css.fontSize) || style.size,
      };
      if (/^(DIV|P)$/.test(node.tagName) && fragments.length) fragments.push({ text: '\n' });
      for (const child of node.childNodes) walk(child, next);
    };
    if (block.kind === 'date') fragments.push({ ...baseline, text: block.date });
    else {
      if (block.kind === 'item' && ownNumbers.has(block.id)) fragments.push({ ...baseline, text: ownNumbers.get(block.id) + '. ' });
      for (const child of template.content.childNodes) walk(child, baseline);
    }
    let indent = 0;
    const indents = state.settings.indents ?? [4];
    for (let index = 0; index < block.depth; index++) {
      const width = indents[index] ?? indents.at(-1) ?? 4;
      indent += (width === 'tab' ? 4 : width) * 120;
    }
    return { level, indent, fragments };
  });
  for (const fragment of paragraphs.flatMap((paragraph) => paragraph.fragments)) {
    if (!fragment.image) continue;
    const original = fragment.image;
    try {
      const image = new Image();
      image.src = 'data:' + original.mime + ';base64,' + original.data;
      await image.decode();
      const factor = Math.min(1, 540 / image.naturalWidth, 650 / image.naturalHeight);
      fragment.width = Math.max(1, Math.round(image.naturalWidth * factor));
      fragment.ratio = image.naturalHeight / image.naturalWidth;
      if (!/\.(png|jpe?g|bmp|gif)$/i.test(original.name)) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        fragment.image = await file('assetFrom', { name: original.name.replace(/\.[^.]+$/, '') + '.png', bytes: await blob.arrayBuffer() });
      }
    } catch (error) {
      if (!/\.(png|jpe?g|bmp|gif)$/i.test(original.name)) {
        delete fragment.image;
        fragment.text = original.name;
        attachments.set(original.id + ':' + original.name, original);
      }
      console.warn('無法讀取圖片尺寸', error);
    }
  }
  return { title: note.title, paragraphs, attachments: [...attachments.values()] };
}

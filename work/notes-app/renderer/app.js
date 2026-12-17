import { mountWorkspace, markdown, reviewImport } from './workspace.js';
import { mountSectionZoom } from './section-zoom.js';
import { blockText, createBlock, createEditor } from './editor.js';
import { linkedRoot, locations, moveGroupForChangedAlias, placeGroup, routeFor, subtree, synchronize } from './relations.js';
import { captureGroup, downloadDocument, insertGroup, usedAssets } from './archive.js';
import { installTools, recoverOnStartup } from './tools.js';
import { applyLayout, layoutOptions, mountLayouts, previewLayout } from './interface.js';
import { mountTasks } from './tasks.js';
import { mountLedger } from './ledger.js';
import { applySnapshot, sameSnapshot, snapshot, unpackSyncData } from './sync.js';
import { mountSync } from './sync-ui.js';
import { demo, demoAPI, experience, mode, offline, preferences, sample, say } from './experience.js';
import { locale, tr, translateMarkup } from './i18n.js';

const $ = (id) => document.getElementById(id);
const scrollPane = $('scroll-pane');
const editorRoot = $('editor');
const localSearch = $('find-input');
const librarySearch = $('library-search');
const settingsDialog = $('settings-dialog');
const timeDialog = $('time-dialog');
const api = demo ? demoAPI(window.notesAPI) : window.notesAPI;
const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
const textIndex = new WeakMap();
const defaultIndents = [4];
let state;
let activeNote;
let saveTimer;
let scrollTimer;
let searchTimer;
let editRevision = 0;
let closing = false;
let restoringScroll = false;
let timeBlock;
let timeNote;
let matches = [];
let matchIndex = -1;
let targetTimer;
const returnStack = [];
let routeMessage = '';
let referenceDraft;
let tasks, ledger;
const panes = [];
let focusedPane = null;

function selectPane(pane) {
  focusedPane = pane;
  const main = editorRoot.closest('.document');
  for (const element of [main, ...panes.map((item) => item.element)]) {
    element.classList.toggle('active-document', element === (pane?.element ?? main));
  }
}
const headingDefaults = { date: 21, 1: 27, 2: 23, 3: 20, 4: 18, 5: 16, 6: 15 };
const liveNotes = () => state.notes.filter((note) => !note.deletedAt);
const locationsNow = () => locations(liveNotes());

function localDate(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const pad = (number) => String(number).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

function dateLabel(value) {
  const date = new Date(value + 'T12:00:00');
  return Number.isNaN(date.valueOf()) ? value : dateFormatter.format(date);
}

function createNote(type, date = localDate()) {
  const note = {
    id: crypto.randomUUID(),
    type,
    title: type === 'journal' ? date + say(' 起的日誌',' 起的日记',' · Journal') : tr('未命名筆記'),
    blocks: type === 'journal' ? [createBlock('date', { date, html: dateLabel(date) }), createBlock()] : [createBlock()],
    folded: [],
    position: null
  };
  return note;
}

function initialState() {
  const journal = createNote('journal');
  return {
    schemaVersion: 1,
    notes: [journal],
    settings: { theme: 'dark', indents: defaultIndents, outline: false },
    activeNoteId: journal.id,
    currentJournalId: journal.id
  };
}

function text(block) {
  if (block.kind === 'date') return dateLabel(block.date);
  const previous = textIndex.get(block);
  if (previous?.html === block.html) return previous.text;
  const value = blockText(block);
  textIndex.set(block, { html: block.html, text: value });
  return value;
}

function status(message, error = false) {
  $('save-status').textContent = demo && !error ? say('示範資料僅供練習','演示数据仅供练习','Practice workspace') : tr(message);
  $('save-status').dataset.error = String(error);
}

async function saveNow() {
  clearTimeout(saveTimer);
  pruneKeywords();
  const revision = editRevision;
  try {
    const result = await api.save(state);
    if (result?.backupWarning) { status('本機已儲存，但自動備份失敗。',true);return true; }
    if (revision === editRevision) {
      status('已儲存到本機');
      deviceSync.saved(() => !state.syncCheckpoint || !sameSnapshot(snapshot(state), state.syncCheckpoint.data));
    }
    return true;
  } catch (error) {
    status(tr('儲存失敗。請按 Ctrl+S 重試。') + (error.message ? ' ' + tr(error.message) : ''), true);
    return false;
  }
}

function scheduleSave() {
  editRevision += 1;
  status('正在等待自動儲存…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 450);
}

function pruneKeywords() {
  if (!state?.keywords?.length) return;
  const retained = new Set();
  for (const note of state.notes) {
    for (const block of note.blocks) retained.add(block.id);
    for (const placement of note.removedPlacements ?? []) {
      for (const block of placement.blocks) retained.add(block.id);
    }
  }
  state.keywords = state.keywords.filter((entry) => retained.has(entry.blockId));
}

function refreshSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (librarySearch.value) renderLibrary();
    if (!$('find-bar').hidden) runFind(false);
    if (!$('outline-panel').hidden) renderOutline();
  }, 140);
}

const editor = createEditor({
  removeEmptyGroup,
  container: editorRoot,
  toolbar: $('toolbar'),
  onChange() {
    if (!state) return;
    synchronize(state.notes, activeNote);
    refreshRelations();
    refreshPanes();
    scheduleSave();
    refreshSearch();
  },
  onComplete(block) { if (!reclassify(activeNote, block)) collect(block); scheduleSave(); },
  onBlur: reclassify,
  onFocus() { selectPane(null); },
  canChangeDepth(note, block, previous, depth) {
    const owner = linkedRoot(note, block);
    const previousOwner = previous?.kind === 'item' ? linkedRoot(note, previous) : null;
    const rejected = (owner && owner !== block && depth <= owner.depth) ||
      (depth > block.depth && previousOwner && previousOwner !== owner && (owner || subtree(note, block).some((item) => item.groupId)));
    if (rejected) {
      routeMessage = tr('這次縮進會跨越歸集組邊界。請用條目操作調整整組。');
      refreshRelations();
    }
    return !rejected;
  },
  onTime: (block) => openTimeDialog(block),
  onFold(blockOrId, collapsed) {
    if (!activeNote) return;
    const id = typeof blockOrId === 'string' ? blockOrId : blockOrId.id;
    const next = new Set(activeNote.folded);
    if (collapsed) next.add(id);
    else next.delete(id);
    activeNote.folded = [...next];
    scheduleSave();
    refreshSearch();
  }
});

function blockRow(id) {
  return editorRoot.querySelector('[data-block-id="' + CSS.escape(id) + '"]');
}

function readPosition(note = activeNote) {
  if (!note || restoringScroll) return;
  const paneTop = scrollPane.getBoundingClientRect().top;
  const visible = [...editorRoot.querySelectorAll('.editor-row[data-block-id]')].filter((row) => !row.hidden);
  let lo = 0;
  let hi = visible.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (visible[mid].getBoundingClientRect().bottom > paneTop) hi = mid;
    else lo = mid + 1;
  }
  const anchor = visible[lo];
  note.position = {
    top: scrollPane.scrollTop,
    blockId: anchor?.dataset.blockId ?? null,
    offset: anchor ? anchor.getBoundingClientRect().top - paneTop : 0
  };
}

function restorePosition(position) {
  restoringScroll = true;
  scrollPane.scrollTop = 0;
  const row = position?.blockId && blockRow(position.blockId);
  if (row && !row.hidden) {
    const offset = row.getBoundingClientRect().top - scrollPane.getBoundingClientRect().top;
    scrollPane.scrollTop = offset - position.offset;
  } else if (position) {
    scrollPane.scrollTop = position.top;
  }
  requestAnimationFrame(() => { restoringScroll = false; });
}

function leaveActive() {
  clearTimeout(scrollTimer);
  readPosition();
  if (activeNote && !activeNote.deletedAt) {
    editor.flush();
    synchronize(state.notes, activeNote);
    const block = selectedBlock();
    if (block?.writtenAt && !$('action-dialog').open) collect(block, false);
  }
}

function revealBlock(id, { focus = false, highlight = true } = {}) {
  const row = blockRow(id);
  if (!row) return;
  if (focus || row.hidden || row.getClientRects().length === 0) editor.focusBlock(id);
  row.scrollIntoView({ block: 'center' });
  if (highlight) {
    editorRoot.querySelector('.outline-target')?.classList.remove('outline-target');
    row.classList.add('outline-target');
    clearTimeout(targetTimer);
    targetTimer = setTimeout(() => row.classList.remove('outline-target'), 1000);
  }
}

function button(label, action, title = label, literal = false) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = literal ? label : tr(label);
  element.title = literal ? title : tr(title);
  element.addEventListener('click', action);
  return element;
}

function displayTitle(note) {
  return note.title.trim() || (note.type === 'journal' ? tr('未命名日誌') : tr('未命名筆記'));
}

function refreshRelations() {
  if (!activeNote) return;
  hydrateAssets(editorRoot);
  hydrateReferences(editorRoot);
  if (activeNote.type === 'note') {
    for (const block of activeNote.blocks) {
      if (!block.groupId) continue;
      const handle = blockRow(block.id)?.querySelector('.editor-number');
      if (handle) {
        handle.draggable = true;
        handle.title = tr('拖動整組到另一個條目之后');
      }
    }
  }
  const block = selectedBlock();
  const route = activeNote.type === 'journal' && block && !linkedRoot(activeNote, block) && routeFor(liveNotes(), block);
  const message = routeMessage || (route ? route.path && !route.parent
    ? tr('找不到歸集位置 ') + route.marker
    : tr('將歸入 ') + displayTitle(route.note) + (route.path ? ' · ' + route.path : '') : '');
  const bar=$('route-status');
  bar.textContent = message;
  const root=block && linkedRoot(activeNote,block);
  const other=root && peerOf(activeNote,root);
  if(other) {
    const journal=activeNote.type === 'journal' ? activeNote : other.note;
    const origin=journal===activeNote?root:other.block;
    const date=journal.blocks.slice(0,journal.blocks.indexOf(origin)+1).reverse().find(b=>b.kind==='date')?.date;
    const name=displayTitle(other.note);
    const link=button([tr('連動'),name,date].filter(Boolean).join(' · '),()=>jumpTo(other.note,other.block),tr('前往連動的原文'),true);
    link.id='linked-origin';
    link.onmousedown=e=>e.preventDefault();
    bar.replaceChildren(link);
  }
  bar.hidden = !message && !other;
}

function hydrateReferences(root) {
  const inline = root.querySelectorAll('[data-reference]');
  const byId = inline.length ? new Map(locationsNow().map((item) => [item.block.id, item])) : null;
  for (const link of inline) {
    const label = byId.get(link.dataset.reference)?.label ?? tr('目標已刪除');
    if (link.textContent !== label) link.textContent = label;
  }
  paintKeywords(root);
}

const keywordRanges = new WeakMap();

function keywordMatches(root, sourceId) {
  if (!state.keywords?.length) return [];
  const targets = new Map();
  const liveIds = new Set(liveNotes().flatMap((note) => note.blocks.map((block) => block.id)));
  for (const entry of state.keywords ?? []) {
    if (liveIds.has(entry.blockId)) targets.set(entry.word, entry.blockId);
  }
  if (!targets.size) return [];
  const escaped = [...targets.keys()].sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(escaped.join('|'), 'gu');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const matches = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.closest('[data-reference], [data-asset]')) continue;
    const field = node.parentElement?.closest('.editor-content');
    if (root.isConnected && !field) continue;
    const ownId = sourceId ?? field?.closest('.editor-row')?.dataset.blockId;
    for (const match of node.data.matchAll(pattern)) {
      const id = targets.get(match[0]);
      if (id === ownId) continue;
      const range = new Range();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      matches.push({ range, id });
    }
  }
  return matches;
}

function paintKeywords(root) {
  keywordRanges.set(root, keywordMatches(root));
  const ranges = [editorRoot, ...panes.map((pane) => pane.root)].flatMap((element) =>
    (keywordRanges.get(element) ?? []).map(({ range }) => range));
  CSS.highlights.set('keyword-links', new Highlight(...ranges));
}

function keywordAt(root, event) {
  const field = event.target.closest('.editor-content');
  if (!field) return null;
  const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
  if (!caret) return null;
  return (keywordRanges.get(root) ?? []).find(({ range }) =>
    range.startContainer === caret.startContainer &&
    caret.startOffset >= range.startOffset && caret.startOffset <= range.endOffset &&
    [...range.getClientRects()].some((rect) =>
      event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom));
}

function configureKeyword(block) {
  openAction('設為關鍵詞', (list, dialog) => {
    const input = document.createElement('input');
    const existing = (state.keywords ?? []).find((entry) => entry.blockId === block.id);
    input.value = existing?.word ?? text(block).trim().split(/\s+/)[0]?.slice(0, 40) ?? '';
    input.maxLength = 40;
    input.setAttribute('aria-label', tr('關鍵詞'));
    const error = document.createElement('p');
    const save = (word) => {
      pruneKeywords();
      state.keywords ??= [];
      if (word && state.keywords.some((entry) => entry.word === word && entry.blockId !== block.id)) {
        error.textContent = tr('這個關鍵詞已指向另一條。');
        return;
      }
      state.keywords = state.keywords.filter((entry) => entry.blockId !== block.id);
      if (word) state.keywords.push({ word, blockId: block.id });
      dialog.close();
      refreshRelations();
      refreshPanes();
      scheduleSave();
    };
    list.append(input, button('儲存關鍵詞', () => { if (input.value.trim()) save(input.value.trim()); }), error);
    if (existing) list.append(button('移除關鍵詞', () => save('')));
    input.onkeydown = (event) => { if (event.key === 'Enter' && !event.isComposing && input.value.trim()) save(input.value.trim()); };
  });
}

function selectedBlock() {
  return activeNote?.blocks.find((block) => block.id === editor.getActiveId());
}

function peerOf(note, root) {
  for (const candidate of state.notes) {
    if (candidate === note || candidate.deletedAt) continue;
    const block = candidate.blocks.find((entry) => entry.groupId === root.groupId);
    if (block) return { note: candidate, block };
  }
  return null;
}

function removeSubtree(note, block) {
  const group = subtree(note, block);
  note.blocks.splice(note.blocks.indexOf(block), group.length);
  return group;
}

function reclassify(note, block) {
  if (!state || note?.deletedAt || !state.notes.includes(note) || !moveGroupForChangedAlias(state.notes, note, block)) return false;
  if (!editor.refreshFromModel(activeNote)) {
    const focused = editorRoot.contains(document.activeElement) && editor.getActiveId();
    readPosition();
    editor.setDocument(activeNote, { indents: state.settings.indents, folded: activeNote.folded });
    restorePosition(activeNote.position);
    if (focused) editor.focusBlock(focused);
  }
  refreshRelations();
  refreshPanes();
  refreshSearch();
  scheduleSave();
  return true;
}

function removeEmptyGroup(note, block) {
  const copies = state.notes.flatMap((item) => item === note ? [] :
    item.blocks.filter((candidate) => candidate.groupId === block.groupId).map((candidate) => ({ item, candidate })));
  if (copies.some(({ item, candidate }) => item.deletedAt || subtree(item, candidate).length > 1 ||
      text(candidate).replace(/\u200B/g, '').trim() || /data-(asset|reference)/.test(candidate.html))) return false;
  for (const { item, candidate } of copies) removeSubtree(item, candidate);
  return true;
}

function collect(block, ask = true, journal = activeNote) {
  if (!state || journal?.type !== 'journal' || !block || block.kind !== 'item') return;
  const owner = linkedRoot(journal, block);
  if (owner && owner !== block) return;
  const route = routeFor(liveNotes(), block);
  const previous = block.groupId && peerOf(journal, block);
  if (previous && block.routeMarker === route?.marker) return;
  if (!route || block.detachedMarker === route.marker) return;
  if ((route.path && !route.parent) || (route.parent && linkedRoot(route.note, route.parent)) ||
      subtree(journal, block).slice(1).some((child) => child.groupId)) {
    routeMessage = tr('無法歸入 {target}。請選擇尚未連結的現有上層條目。', {target:route.marker});
    refreshRelations();
    return;
  }
  if (previous && !ask) return;
  if (previous && !window.confirm(tr('移到「{name}」的 {target}？連結仍會指向原條目，編號會更新。', {name:displayTitle(route.note), target:route.marker}))) return;
  const existing = previous ? removeSubtree(previous.note, previous.block) : [];
  placeGroup(journal, block, route, existing);
  routeMessage = tr('已歸入 ') + route.marker;
  refreshRelations();
  refreshPanes();
  scheduleSave();
}

function openAction(title, setup, literal = false) {
  const dialog = $('action-dialog');
  dialog.setAttribute('closedby', 'any');
  if (dialog.open) dialog.close();
  const heading = document.createElement('h2');
  heading.textContent = literal ? title : tr(title);
  const list = document.createElement('div');
  list.className = 'dialog-list';
  dialog.replaceChildren(heading, list, button('關閉', () => dialog.close()));
  setup(list, dialog);
  dialog.showModal();
}

function jumpTo(note, block) {
  readPosition();
  returnStack.push({ note: activeNote, position: activeNote.position });
  $('return-link').disabled = false;
  switchNote(note, block.id);
}

function returnFromLink() {
  const origin = returnStack.pop();
  if (!origin) return;
  if (origin.pane && panes.includes(origin.pane)) {
    setPane(origin.pane, origin.note);
    renderPane(origin.pane, null, origin.position);
    $('return-link').disabled = !returnStack.length;
    return;
  }
  switchNote(origin.note);
  restorePosition(origin.position);
  $('return-link').disabled = !returnStack.length;
}

function referenceTarget(id) {
  return locationsNow().find((item) => item.block.id === id);
}

function makeReferenceDraft(token = '', root = editorRoot) {
  const selection = window.getSelection();
  if (!selection.rangeCount) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const field = range.startContainer.parentElement?.closest('.editor-content') ??
    (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer.closest('.editor-content') : null);
  if (!field || !root.contains(field) || !field.contains(range.endContainer)) return null;
  if (token && range.collapsed && range.startContainer.nodeType === Node.TEXT_NODE) {
    range.setStart(range.startContainer, range.startOffset - token.length);
  }
  return { range, field };
}

function insertReference(target, draft) {
  if (!draft?.field.isConnected) return;
  const tag = document.createElement('span');
  tag.dataset.reference = target.block.id;
  tag.contentEditable = 'false';
  tag.textContent = target.label;
  draft.field.focus();
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(draft.range);
  document.execCommand('insertHTML', false, tag.outerHTML + '&nbsp;');
  $('reference-suggestion').hidden = true;
}

function chooseReference(query = '', draft = makeReferenceDraft()) {
  if (!draft) {
    window.alert(tr('請先把光標放在要插入引用的條目中。'));
    return;
  }
  $('reference-suggestion').hidden = true;
  openAction('插入引用', (list, dialog) => {
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = tr('筆記名、關鍵詞、編號或正文');
    input.setAttribute('aria-label', tr('搜尋引用目標'));
    input.value = query;
    const all = locationsNow();
    const render = () => {
      const value = input.value.trim().toLocaleLowerCase();
      const found = all.filter((entry) => {
        const index = [entry.label, entry.path, displayTitle(entry.note), text(entry.block)].join(' ').toLocaleLowerCase();
        return index.includes(value) && text(entry.block).trim();
      }).slice(0, 60);
      list.replaceChildren(...found.map((entry) => button(
        entry.label + ' · ' + displayTitle(entry.note) + ' · ' + text(entry.block).slice(0, 100),
        () => { dialog.close(); insertReference(entry, draft); }
      )));
      if (!found.length) list.textContent = tr('沒有匹配的條目');
    };
    list.before(input);
    input.addEventListener('input', render);
    render();
    requestAnimationFrame(() => input.focus());
  });
}

function suggestReference() {
  const suggestion = $('reference-suggestion');
  suggestion.hidden = true;
  const selection = window.getSelection();
  const node = selection.anchorNode;
  if (!selection.isCollapsed || node?.nodeType !== Node.TEXT_NODE || !editorRoot.contains(node)) return;
  const before = node.textContent.slice(0, selection.anchorOffset);
  if (before.endsWith('[[')) {
    chooseReference('', makeReferenceDraft('[['));
    return;
  }
  const token = before.match(/(?:^|\s)((?:[\p{L}\w-]+\.)?\d+(?:\.\d+)+|[\p{L}\w-]+\.\d+)$/u)?.[1];
  if (!token || before === token && activeNote.type === 'journal' && /^[\p{L}\w-]+\.\d/u.test(token)) return;
  const all = locationsNow();
  if (!all.some((entry) => entry.path === token || entry.label === token)) return;
  referenceDraft = makeReferenceDraft(token);
  if (!referenceDraft) return;
  const link = button(tr('引用 ') + token + '…', () => chooseReference(token, referenceDraft));
  link.onmousedown = (event) => event.preventDefault();
  suggestion.replaceChildren(link);
  suggestion.hidden = false;
}

function* backlinks(block) {
  for (const entry of locationsNow()) {
    const template = document.createElement('template');
    template.innerHTML = entry.block.html;
    if (template.content.querySelector('[data-reference="' + CSS.escape(block.id) + '"]') ||
        keywordMatches(template.content, entry.block.id).some(match=>match.id===block.id))yield entry;
  }
}

function showBacklinks() { $('open-backlinks').click(); }

function redrawActive() {
  readPosition();
  editor.setDocument(activeNote, { indents: state.settings.indents, folded: activeNote.folded });
  restorePosition(activeNote.position);
  refreshRelations();
  refreshPanes();
  refreshSearch();
  scheduleSave();
}

function moveGroup(root) {
  const group = new Set(subtree(activeNote, root));
  const options = locations([activeNote]).filter((entry) => {
    const owner = linkedRoot(activeNote, entry.block);
    return !group.has(entry.block) && (!owner || owner === entry.block);
  });
  openAction('移動整組', (list, dialog) => {
    function move(parent, after) {
      dialog.close();
      movePlacement(root, parent, after);
    }
    list.append(button('移到筆記開頭', () => move(null, false)), button('移到筆記末尾', () => move(null, true)));
    for (const option of options) {
      const label = option.path + ' ' + text(option.block).slice(0, 45);
      list.append(button(tr('放在 {name} 之後', {name:label}), () => move(option.block, true)));
      if (!option.block.groupId) list.append(button(tr('歸入 {name} 下', {name:label}), () => move(option.block, false)));
    }
  });
}

function movePlacement(root, parent, after) {
  if (parent && subtree(activeNote, root).includes(parent)) return;
  const blocks = removeSubtree(activeNote, root);
  const index = parent ? activeNote.blocks.indexOf(parent) + subtree(activeNote, parent).length : after ? activeNote.blocks.length : 0;
  const depth = parent ? parent.depth + (after ? 0 : 1) : 0;
  const delta = depth - root.depth;
  blocks.forEach((block) => { block.depth += delta; });
  activeNote.blocks.splice(index, 0, ...blocks);
  redrawActive();
  revealBlock(root.id, { focus: true });
}

function blockActions() {
  const block = selectedBlock();
  if (!block || block.kind !== 'item') return;
  const root = linkedRoot(activeNote, block);
  const peer = root && peerOf(activeNote, root);
  openAction('條目操作', (list, dialog) => {
    list.append(button('設為關鍵詞', () => { dialog.close(); configureKeyword(block); }));
    list.append(button('添加書籤', () => { dialog.close(); addBookmark(activeNote, block); }));
    list.append(button('查看被引用位置', () => { dialog.close(); showBacklinks(block); }));
    if (peer) {
      const target = subtree(peer.note, peer.block).find((entry) => entry.sharedKey === block.sharedKey) ?? peer.block;
      list.append(button(peer.note.type === 'journal' ? '查看日誌原文' : '查看專題位置', () => {
        dialog.close();
        jumpTo(peer.note, target);
      }));
    }
    if (root && activeNote.type === 'note') {
      list.append(button('移動整組', () => { dialog.close(); moveGroup(root); }));
      list.append(button('從專題移出', () => {
        if (!peer || !window.confirm(tr('從專題移出整組？日誌原文會保留。'))) return;
        peer.block.detachedMarker = peer.block.routeMarker;
        delete peer.block.groupId;
        removeSubtree(activeNote, root);
        dialog.close();
        redrawActive();
      }));
    }
    list.append(button('刪除條目及子條目', () => {
      if (peer && activeNote.type === 'note' && block !== root) {
        window.alert(tr('這個子條目與日誌共用結構。請從日誌刪除它，或把整個歸集組從專題移出。'));
        return;
      }
      const linked = subtree(activeNote, block).filter((entry) => entry.groupId)
        .map((entry) => peerOf(activeNote, entry)).filter(Boolean);
      const isJournal = activeNote.type === 'journal';
      if (!window.confirm(isJournal && (peer || linked.length) ? tr('將刪除日誌和專題中的對應內容。繼續？') :
        linked.length ? tr('將刪除專題中的條目及其子條目，並保留日誌原文。繼續？') : tr('將刪除此條目及其子條目。繼續？'))) return;
      for (const entry of linked) {
        if (isJournal) removeSubtree(entry.note, entry.block);
        else {
          entry.block.detachedMarker = entry.block.routeMarker;
          delete entry.block.groupId;
        }
      }
      removeSubtree(activeNote, block);
      if (!activeNote.blocks.length) activeNote.blocks.push(createBlock());
      synchronize(state.notes, activeNote);
      dialog.close();
      redrawActive();
    }));
  });
}

function configureAlias() {
  if (activeNote.type !== 'note') return;
  openAction('專題與引用簡稱', (list, dialog) => {
    const input = document.createElement('input');
    input.placeholder = tr('例如 執');
    input.value = activeNote.alias ?? '';
    input.setAttribute('aria-label', tr('專題簡稱'));
    const error = document.createElement('div');
    error.setAttribute('role', 'alert');
    const save = () => {
      const alias = input.value.trim();
      if ((alias && !/^[\p{L}][\p{L}\p{N}_-]{0,19}$/u.test(alias)) ||
          (alias && liveNotes().some((note) => note !== activeNote && note.alias === alias))) {
        error.textContent = tr('請輸入唯一簡稱，以文字開頭，可含數字、下劃線和連字符。');
        return;
      }
      if (alias) activeNote.alias = alias;
      else delete activeNote.alias;
      refreshRelations();
      renderLibrary();
      scheduleSave();
      dialog.close();
    };
    input.onkeydown = (event) => { if (event.key === 'Enter' && !event.isComposing) save(); };
    list.append(input, error, button('儲存簡稱', save));
  });
}

function filterTopicDates() {
  const note = activeNote;
  openAction('按寫作日期篩選', (list, dialog) => {
    const from = document.createElement('input');
    const to = document.createElement('input');
    for (const [input, label] of [[from, '開始日期'], [to, '結束日期']]) {
      input.type = 'date';
      input.setAttribute('aria-label', tr(label));
      const field = document.createElement('label');
      field.append(tr(label) + ' ', input);
      list.before(field);
    }
    const render = () => {
      const matching = locations([note]).filter(({ block }) => {
        if (!block.writtenAt || !text(block).trim()) return false;
        const date = new Date(block.writtenAt);
        const local = new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        return (!from.value || local >= from.value) && (!to.value || local <= to.value);
      });
      list.replaceChildren(...matching.map(({ block, path }) => button(path + ' · ' + text(block).slice(0, 75), () => {
        dialog.close();
        revealBlock(block.id);
      })));
      if (!matching.length) list.textContent = tr('這個日期范圍內沒有條目。');
    };
    from.oninput = to.oninput = render;
    render();
  });
}

function orderedLibraryNotes() {
  return liveNotes().filter(note => note.type === 'note').reverse().map((note, index) => ({ note, rank: note.libraryOrder ?? index })).sort((a, b) => a.rank - b.rank).map(item => item.note);
}
function moveLibrary(source, target, after = false) {
  if (source.kind === 'folder' && target.kind === 'folder') {
    const folders = state.folders.filter(f => !f.deleted).sort((a,b)=>(a.order??0)-(b.order??0));
    const item = folders.find(f=>f.id===source.id); if (!item || source.id===target.id) return;
    const rest = folders.filter(f=>f!==item), index = rest.findIndex(f=>f.id===target.id);
    rest.splice(index + (after ? 1 : 0), 0, item); rest.forEach((f,i)=>f.order=i);
  } else if (source.kind === 'note') {
    const item = liveNotes().find(n=>n.id===source.id && n.type==='note'); if (!item || source.id===target.id) return;
    const rest = orderedLibraryNotes().filter(n=>n!==item);
    if (target.kind==='note') {
      const to = rest.find(n=>n.id===target.id); if (!to) return;
      item.folderId = to.folderId ?? ''; rest.splice(rest.indexOf(to)+(after?1:0),0,item);
    } else if (target.kind==='folder') {
      item.folderId = target.id; const members = rest.filter(n=>n.folderId===target.id);
      const at = members.length ? rest.indexOf(after ? members.at(-1) : members[0])+(after?1:0) : rest.length;
      rest.splice(at,0,item);
    } else return;
    rest.forEach((n,i)=>n.libraryOrder=i);
  } else return;
  scheduleSave(); renderLibrary();
}
let libraryDrag;
const openLibraryFolders = new Set();
function libraryDropTarget(node, kind, id) {
  node.dataset.libraryKind=kind; node.dataset.libraryId=id;
  node.ondragover=event=>{ if (!libraryDrag) return; event.preventDefault(); node.classList.add('library-drop'); };
  node.ondragleave=()=>node.classList.remove('library-drop');
  node.ondrop=event=>{ event.preventDefault(); event.stopPropagation(); node.classList.remove('library-drop'); if(libraryDrag) moveLibrary(libraryDrag,{kind,id},event.clientY>node.getBoundingClientRect().top+node.getBoundingClientRect().height/2); libraryDrag=null; };
}
function libraryDragSource(node, kind, id) {
  node.draggable=true;
  node.ondragstart=event=>{ libraryDrag={kind,id}; event.dataTransfer.setData('application/guazheng-note',id); };
  node.ondragend=()=>{ libraryDrag=null; document.querySelectorAll('.library-drop').forEach(n=>n.classList.remove('library-drop')); };
  const handle=document.createElement('span'); handle.textContent='⠿'; handle.className='library-drag-handle'; handle.title=tr('拖動排序'); handle.onclick=event=>{event.preventDefault();event.stopPropagation();}; node.prepend(handle);
  handle.onpointerdown=event=>{
    if(event.pointerType==='mouse')return; event.preventDefault(); event.stopPropagation(); handle.setPointerCapture(event.pointerId);
    let moved=false, target; const startY=event.clientY;
    handle.onpointermove=e=>{ if(Math.abs(e.clientY-startY)>8)moved=true; if(!moved)return; document.querySelectorAll('.library-drop').forEach(n=>n.classList.remove('library-drop')); target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-library-kind]'); target?.classList.add('library-drop'); };
    handle.onpointerup=e=>{ event.stopPropagation(); if(moved&&target)moveLibrary({kind,id},{kind:target.dataset.libraryKind,id:target.dataset.libraryId},e.clientY>target.getBoundingClientRect().top+target.getBoundingClientRect().height/2); document.querySelectorAll('.library-drop').forEach(n=>n.classList.remove('library-drop')); handle.onpointermove=null;handle.onpointerup=null; };
    handle.onpointercancel=()=>{ document.querySelectorAll('.library-drop').forEach(n=>n.classList.remove('library-drop'));handle.onpointermove=null;handle.onpointerup=null; };
  };
}

function renderLibrary() {
  const list = $('note-list');
  const query = librarySearch.value.trim().toLocaleLowerCase();
  const grouped = { journal: [], note: [] };
  state.folders ??= [];
  if (!$('new-folder')) { const add = button('新增資料夾', () => openAction('新增資料夾', (list, dialog) => { const input = document.createElement('input'); input.maxLength = 80; input.placeholder = tr('資料夾名稱'); list.append(input, button('儲存', () => { if (!input.value.trim()) return; state.folders.push({ id: crypto.randomUUID(), title: input.value.trim(), order: Math.max(-1, ...state.folders.map(f=>f.order??0))+1 }); scheduleSave(); renderLibrary(); dialog.close(); })); })); add.id = 'new-folder'; $('new-note').after(add); }
  const shared = new Map();
  function decorate(link, note, block, title) {
    if (!query) return;
    const date = block?.writtenAt?.slice(0, 10) ?? (block?.kind === 'date' ? block.date : undefined);
    const summary = document.createElement('small');
    const source = block ? text(block).replace(/\s+/g, ' ') : title;
    const index = source.toLocaleLowerCase().indexOf(query);
    if (date) summary.append(date + ' · ');
    if (index < 0) summary.append(source.slice(0, 70));
    else {
      const start = Math.max(0, index - 24);
      const mark = document.createElement('mark');
      mark.textContent = source.slice(index, index + query.length);
      summary.append((start ? '…' : '') + source.slice(start, index), mark, source.slice(index + query.length, index + query.length + 35));
    }
    link.append(summary);
  }
  for (const note of [...liveNotes().filter(n=>n.type==='journal').reverse(), ...orderedLibraryNotes()]) {
    const title = displayTitle(note);
    let found;
    if (query && !title.toLocaleLowerCase().includes(query)) {
      for (const block of note.blocks) {
        if (!text(block).toLocaleLowerCase().includes(query)) continue;
        if (block.sharedKey && linkedRoot(note, block)) {
          if (!shared.has(block.sharedKey)) shared.set(block.sharedKey, []);
          shared.get(block.sharedKey).push({ note, block });
        } else {
          found ??= block;
        }
      }
      if (!found) continue;
    }
    grouped[note.type].push(button(title, () => {
      if (query && focusedPane) setPane(focusedPane, note, found?.id);
      else switchNote(note, found?.id);
      if (window.innerWidth <= 710) setSidebar(false);
    }, found ? title + ' · ' + text(found).slice(0, 100) : title, true));
    grouped[note.type].at(-1).dataset.folder = note.folderId ?? '';
    grouped[note.type].at(-1).draggable = note.type === 'note';
    if(note.type==='note') { libraryDropTarget(grouped[note.type].at(-1),'note',note.id); libraryDragSource(grouped[note.type].at(-1),'note',note.id); }
    decorate(grouped[note.type].at(-1), note, found, title);
    grouped[note.type].at(-1).setAttribute('aria-current', String(note.id === activeNote?.id ? 'page' : 'false'));
    grouped[note.type].at(-1).oncontextmenu = (event) => {
      event.preventDefault();
      openNoteActions(note);
    };
  }
  list.replaceChildren();
  for (const entries of shared.values()) {
    const first = entries[0];
    const row = document.createElement('div');
    row.className = 'nav-label';
    row.textContent = text(first.block).slice(0, 75);
    list.append(row);
    for (const { note, block } of entries) {
      const link = button((note.type === 'journal' ? tr('打開日誌 · ') : tr('打開專題 · ')) + displayTitle(note),
        () => focusedPane ? setPane(focusedPane, note, block.id) : switchNote(note, block.id));
      decorate(link, note, block, displayTitle(note));
      list.append(link);
    }
  }
  for (const [type, label] of [['journal', '日誌'], ['note', '筆記']]) {
    if (!grouped[type].length && (type !== 'note' || query || !state.folders.some(folder => !folder.deleted))) continue;
    const heading = document.createElement('div');
    heading.className = 'nav-label';
    heading.textContent = tr(label);
    list.append(heading);
    if (type === 'journal') { list.append(...grouped[type]); continue; }
    const folders = [{ id: '', title: tr('未分類') }, ...state.folders.filter(folder => !folder.deleted).sort((a,b)=>(a.order??0)-(b.order??0))];
    for (const folder of folders) {
      if (!folder.id) {
        list.append(...grouped[type].filter(link => !state.folders.some(f => f.id === link.dataset.folder && !f.deleted)));
        continue;
      }
      const details = document.createElement('details');
      details.dataset.folder=folder.id;
      details.open = Boolean(query) || openLibraryFolders.has(folder.id);
      if (!query) details.ontoggle = () => {
        if (details.open) openLibraryFolders.add(folder.id);
        else openLibraryFolders.delete(folder.id);
      };
      const summary = document.createElement('summary'); summary.textContent = folder.title;
      details.append(summary, ...grouped[type].filter(link => (state.folders.some(f => f.id === link.dataset.folder && !f.deleted) ? link.dataset.folder : '') === folder.id));
      libraryDropTarget(summary,'folder',folder.id); libraryDragSource(summary,'folder',folder.id);
      if (folder.id) summary.oncontextmenu = event => { event.preventDefault(); openAction('資料夾', (list, dialog) => {
        const input = document.createElement('input'); input.value = folder.title; input.maxLength = 80;
        list.append(input, button('儲存', () => { if (!input.value.trim()) return; folder.title = input.value.trim(); scheduleSave(); renderLibrary(); dialog.close(); }), button('刪除資料夾', () => { if (!window.confirm(tr('刪除資料夾？筆記將移到未分類。'))) return; folder.deleted = true; for (const note of state.notes) if (note.folderId === folder.id) note.folderId = ''; scheduleSave(); renderLibrary(); dialog.close(); }));
      }); };
      list.append(details);
    }
  }
  if (!list.children.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = tr('沒有匹配的筆記');
    list.append(empty);
  }
}

let outlineSections = [];
let outlineFrame;

function updateOutlinePosition() {
  if ($('outline-panel').hidden) return;
  const threshold = scrollPane.getBoundingClientRect().top + 36;
  let current;
  for (const section of outlineSections) {
    if (!section.row || section.row.hidden) continue;
    if (section.row.getBoundingClientRect().top > threshold && current) break;
    current = section;
  }
  const previous = $('outline').querySelector('[aria-current="location"]');
  if (previous !== current?.link) {
    previous?.removeAttribute('aria-current');
    current?.link.setAttribute('aria-current', 'location');
  }
}

function renderOutline() {
  const outline = $('outline');
  const fragment = document.createDocumentFragment();
  outlineSections = [];
  const numbers = new Map([...editorRoot.querySelectorAll('.editor-number')]
    .map((label) => [label.closest('.editor-row').dataset.blockId, label.textContent]));
  for (const block of activeNote.blocks) {
    let label = text(block).trim().replace(/\s+/g, ' ');
    if (block.kind === 'item') {
      if (!label) continue;
      const number = numbers.get(block.id);
      if (number) label = number + ' ' + label;
    } else if (block.kind !== 'date' && block.kind !== 'heading') {
      continue;
    }
    if (!label) continue;
    const link = button(label, () => revealBlock(block.id), label, true);
    const row = blockRow(block.id);
    if (block.kind !== 'item' || block.level || block.depth === 0) outlineSections.push({ row, link });
    if (block.kind === 'item') link.oncontextmenu = (event) => {
      event.preventDefault();
      const siblings = activeNote.blocks.filter((item) => item.kind === 'item' && item.depth === block.depth &&
        blockRow(item.id)?.querySelector('.editor-fold')?.style.visibility === 'visible');
      for (const item of siblings) if (!activeNote.folded.includes(item.id)) editor.toggleFold(item.id);
      updateOutlinePosition();
    };
    const depth = block.kind === 'item' ? (block.depth || 0) : block.kind === 'heading' ? (block.level || 1) - 1 : 0;
    link.style.paddingInlineStart = Math.min(depth, 8) * 10 + 9 + 'px';
    fragment.append(link);
  }
  if (!fragment.childNodes.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = tr('還沒有標題或條目');
    fragment.append(empty);
  }
  outline.replaceChildren(fragment);
  updateOutlinePosition();
}

function switchNote(note, target) {
  if (activeNote === note) {
    if (target) revealBlock(target);
    return;
  }
  leaveActive();
  routeMessage = '';
  activeNote = note;
  state.activeNoteId = note.id;
  note.folded ??= [];
  editor.setDocument(note, { indents: state.settings.indents, folded: note.folded });
  $('topic-alias').disabled = note.type !== 'note';
  $('topic-dates').disabled = note.type !== 'note';
  $('reference-suggestion').hidden = true;
  refreshRelations();
  restorePosition(note.position);
  renderLibrary();
  if (!$('outline-panel').hidden) renderOutline();
  runFind(false);
  if (target) revealBlock(target);
  scheduleSave();
}

function openJournalDate(date) {
  let journal = liveNotes().find((note) => note.id === state.currentJournalId);
  if (!journal) { addNote('journal'); journal = activeNote; }
  const existing = [journal, ...liveNotes().reverse().filter((note) => note !== journal && note.type === 'journal')]
    .find((note) => note.blocks.some((block) => block.kind === 'date' && block.date === date));
  if (existing) {
    const index = existing.blocks.findIndex((block) => block.kind === 'date' && block.date === date);
    switchNote(existing, existing.blocks[index].id);
    const next = existing.blocks[index + 1];
    if (!next || next.kind === 'date') {
      const item = createBlock();
      existing.blocks.splice(index + 1, 0, item);
      editor.setDocument(existing, { indents: state.settings.indents, folded: existing.folded });
      revealBlock(item.id, { focus: true, highlight: false });
      scheduleSave();
    }
    return;
  }
  if (date < journal.blocks.find((block) => block.kind === 'date')?.date) {
    const previous = liveNotes().reverse().find((note) => note.type === 'journal' && note !== journal &&
      note.blocks.some((block) => block.kind === 'date' && block.date <= date));
    if (previous) journal = previous;
  }
  switchNote(journal);
  leaveActive();
  const nextDate = journal.blocks.findIndex((block) => block.kind === 'date' && block.date > date);
  let insertAt = nextDate === -1 ? journal.blocks.length : nextDate;
  // Drop unused continuation rows before the new day so they do not consume a number.
  while (insertAt > 0) {
    const previous = journal.blocks[insertAt - 1];
    if (previous.kind !== 'item' || previous.writtenAt || text(previous).trim()) break;
    journal.blocks.splice(--insertAt, 1);
  }
  const section = createBlock('date', { date, html: dateLabel(date) });
  const item = createBlock();
  journal.blocks.splice(insertAt, 0, section, item);
  editor.setDocument(journal, { indents: state.settings.indents, folded: journal.folded });
  renderOutline();
  runFind(false);
  revealBlock(item.id, { focus: true, highlight: false });
  scheduleSave();
  refreshPanes();
}

function addNote(type) {
  const note = createNote(type);
  state.notes.push(note);
  if (type === 'journal') state.currentJournalId = note.id;
  switchNote(note);
  refreshPanes();
  if (type === 'note') {
    renameNote(note);
  } else {
    revealBlock(note.blocks[1].id, { focus: true, highlight: false });
  }
}

function localMatches(query) {
  const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const results = [];
  for (const row of editorRoot.querySelectorAll('.editor-row[data-block-id]')) {
    const content = row.querySelector('.editor-content') || row;
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let value = '';
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.length) continue;
      nodes.push({ node, start: value.length, end: value.length + node.length });
      value += node.textContent;
    }
    for (const match of value.matchAll(expression)) {
      const end = match.index + match[0].length;
      const first = nodes.find((entry) => entry.end > match.index);
      const last = nodes.find((entry) => entry.end >= end);
      const range = new Range();
      range.setStart(first.node, match.index - first.start);
      range.setEnd(last.node, end - last.start);
      results.push({ id: row.dataset.blockId, range });
    }
  }
  return results;
}

function showMatch() {
  $('find-count').textContent = matches.length ? (matchIndex + 1) + ' / ' + matches.length : localSearch.value ? tr('0 處') : '';
  $('find-prev').disabled = $('find-next').disabled = !matches.length;
  CSS.highlights.delete('note-match-current');
  if (matches[matchIndex]) CSS.highlights.set('note-match-current', new Highlight(matches[matchIndex].range));
}

function revealMatch(match) {
  revealBlock(match.id, { highlight: false });
  const line = match.range.getBoundingClientRect();
  if (line.height) {
    const pane = scrollPane.getBoundingClientRect();
    scrollPane.scrollTop += line.top - pane.top - pane.height * 0.4;
  }
}

function runFind(jump) {
  CSS.highlights.delete('note-matches');
  const query = $('find-bar').hidden ? '' : localSearch.value.trim();
  matches = query ? localMatches(query) : [];
  matchIndex = matches.length ? (jump ? 0 : Math.max(0, Math.min(matchIndex, matches.length - 1))) : -1;
  if (matches.length) CSS.highlights.set('note-matches', new Highlight(...matches.map(({ range }) => range)));
  showMatch();
  if (jump && matches.length) revealMatch(matches[0]);
}

function moveMatch(offset) {
  if (!matches.length) return;
  matchIndex = (matchIndex + offset + matches.length) % matches.length;
  showMatch();
  revealMatch(matches[matchIndex]);
}

function setFind(open) {
  $('find-bar').hidden = !open;
  $('find-toggle').setAttribute('aria-expanded', String(open));
  if (open) {
    localSearch.focus();
    localSearch.select();
  }
  runFind(false);
}

function setOutline(open, persist = true) {
  $('outline-panel').hidden = !open;
  $('outline-toggle').setAttribute('aria-expanded', String(open));
  if (open) renderOutline();
  if (persist) {
    state.settings.outline = open;
    scheduleSave();
  }
}

function setSidebar(open) {
  $('sidebar').hidden = !open;
  $('sidebar-resize').hidden = !open;
  $('sidebar-toggle').setAttribute('aria-expanded', String(open));
}

function bindSidebarResize() {
  const handle = $('sidebar-resize');
  const sidebar = $('sidebar');
  const key = 'sidebar-width';
  const defaultWidth = 225;
  let width = Number(preferences.getItem(key)) || defaultWidth;
  const limit = () => Math.min(520, Math.floor(innerWidth * .55));
  const clamp = value => Math.min(limit(), Math.max(120, Math.round(value)));
  const apply = () => {
    const actual = clamp(width);
    sidebar.parentElement.style.setProperty('--sidebar-width', actual + 'px');
    handle.setAttribute('aria-valuemin', '120');
    handle.setAttribute('aria-valuemax', String(limit()));
    handle.setAttribute('aria-valuenow', String(actual));
  };
  const remember = () => preferences.setItem(key, String(width));
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('is-resizing');
  };
  handle.onpointermove = event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    width = clamp(event.clientX - sidebar.getBoundingClientRect().left);
    apply();
  };
  handle.onlostpointercapture = () => {
    handle.classList.remove('is-resizing');
    remember();
  };
  handle.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
    event.preventDefault();
    width = clamp(event.key === 'Home' ? defaultWidth : clamp(width) + (event.key === 'ArrowLeft' ? -16 : 16));
    apply();
    remember();
  };
  window.addEventListener('resize', apply);
  apply();
}

const matrixDefaults = { accent: '#1eff5a', bg: '#040805', fg: '#b8ffca' };
const appearancePresets = () => Array.isArray(state.settings.appearancePresets) ? state.settings.appearancePresets : [];
const activeAppearancePreset = () => appearancePresets().find(item => item.id === state.settings.appearancePresetId);
const appearanceFont = () => activeAppearancePreset()?.font ?? state.settings.appearanceFonts?.[state.settings.theme];
const matrixColors = () => {
  const preset = activeAppearancePreset();
  return preset ? preset.colors : state.settings.matrixColors;
};

function renderAppearancePresets() {
  const active = activeAppearancePreset();
  const select = $('appearance-preset');
  select.replaceChildren(new Option(tr('使用內建模式'), ''),
    ...appearancePresets().map(item => new Option(item.name, item.id)));
  select.value = active?.id ?? '';
  $('appearance-preset-name').value = active?.name ?? '';
}

function previewMatrixColor(key, value) {
  $('matrix-' + key).value = value;
  document.documentElement.style.setProperty('--matrix-' + key, value);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme').value = theme;
  $('matrix-colors').hidden = theme !== 'matrix';
  const font = appearanceFont();
  const root = document.documentElement;
  const customFont = typeof font === 'string' && Boolean(font);
  root.toggleAttribute('data-custom-font', customFont);
  if (customFont) {
    root.style.setProperty('--appearance-font', genericAppearanceFonts.includes(font) ? font : CSS.escape(font));
  } else root.style.removeProperty('--appearance-font');
  fillAppearanceFonts();
  for (const [key, fallback] of Object.entries(matrixDefaults)) {
    const saved = matrixColors()?.[key];
    const value = /^#[a-f\d]{6}$/i.test(saved) ? saved : fallback;
    previewMatrixColor(key, value);
    const hex = $('matrix-' + key + '-hex');
    hex.value = value.toUpperCase();
    hex.removeAttribute('aria-invalid');
  }
}

function openSettings() {
  const fields = $('indent-fields');
  fields.replaceChildren();
  for (let index = 0; index < Math.max(8, state.settings.indents.length); index += 1) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    label.textContent = tr('第 {n} 層', {n:index+2});
    input.type = 'text';
    input.maxLength = 3;
    input.value = state.settings.indents[index] ?? '';
    label.append(input);
    fields.append(label);
  }
  $('settings-error').textContent = '';
  const headings = $('heading-fields');
  headings.replaceChildren();
  for (const [level, size] of Object.entries(headingDefaults)) {
    const label = document.createElement('label');
    label.textContent = level === 'date' ? tr('日誌日期') : tr('標題 {n}', {n:level});
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '10'; input.max = '80'; input.required = true;
    input.dataset.heading = level;
    input.value = state.settings.headingSizes?.[level] ?? size;
    label.append(input);
    headings.append(label);
  }
  settingsDialog.returnValue = '';
  settingsDialog.showModal();
  void refreshLoginStart();
}

async function refreshLoginStart(requested) {
  const control = $('login-start');
  control.disabled = true;
  let enabled = null;
  try {
    enabled = await api.loginStart(requested);
  } catch {
    enabled = null;
  } finally {
    control.disabled = enabled === null;
    control.value = enabled === null ? '' : enabled ? 'on' : 'off';
  }
}

function saveSettings(event) {
  if (!settingsDialog.querySelector('form').checkValidity()) return;
  const widths = [...$('indent-fields').querySelectorAll('input')].map((input) => input.value.trim().toLowerCase());
  if (widths.some((value) => value && value !== 'tab' && !/^(?:[1-9]|1\d|20)$/.test(value))) {
    event.preventDefault();
    $('settings-error').textContent = tr('請填 1 至 20、tab，或留空沿用上一層。');
    return;
  }
  let last = defaultIndents[0];
  const indents = widths.map((value) => {
    if (value) last = value === 'tab' ? value : Number(value);
    return last;
  });
  state.settings.indents = indents;
  state.settings.headingSizes = Object.fromEntries([...$('heading-fields').querySelectorAll('input')]
    .map((input) => [input.dataset.heading, Number(input.value)]));
  applyHeadingSizes();
  editor.setIndents(indents);
  for (const pane of panes) pane.editor.setIndents(indents);
  scheduleSave();
}

function openTimeDialog(block, note = activeNote) {
  if (!block || timeDialog.open) return;
  timeBlock = block;
  timeNote = note;
  const date = block.writtenAt ? new Date(block.writtenAt) : null;
  const local = date && new Date(date.valueOf() - date.getTimezoneOffset() * 60000);
  $('written-time').value = local && !Number.isNaN(local.valueOf()) ? local.toISOString().slice(0, 16) : '';
  timeDialog.returnValue = '';
  timeDialog.showModal();
}

async function fileOperation(action, value) {
  try { return await api.file(action, value); }
  catch (error) { window.alert(tr(error.message)); return null; }
}

function hydrateAssets(root) {
  for (const tag of root.querySelectorAll('[data-asset]')) {
    const asset = state.assets?.[tag.dataset.asset];
    if (!asset?.mime || tag.querySelector('img')) continue;
    const image = document.createElement('img');
    image.alt = tag.dataset.name || asset.name;
    image.loading = 'lazy';
    image.src = 'data:' + asset.mime + ';base64,' + asset.data;
    tag.replaceChildren(image);
  }
}

function insertAssets(assets, draft) {
  if (!assets?.length || !draft?.field.isConnected) return;
  const tags = assets.map((asset) => {
    state.assets ??= {};
    state.assets[asset.id] ??= asset;
    const tag = document.createElement('span');
    tag.dataset.asset = asset.id;
    tag.dataset.name = asset.name;
    tag.contentEditable = 'false';
    tag.textContent = asset.name;
    return tag.outerHTML;
  });
  draft.field.focus();
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(draft.range);
  document.execCommand('insertHTML', false, tags.join('&nbsp;') + '&nbsp;');
}

function openAsset(tag) {
  const asset = state.assets?.[tag.dataset.asset];
  if (!asset) return;
  const file = { ...asset, name: tag.dataset.name || asset.name };
  if (!file.mime) { void fileOperation('open', file); return; }
  openAction(file.name, (list) => {
    const image = document.createElement('img');
    image.className = 'attachment-preview';
    image.alt = file.name;
    image.src = 'data:' + file.mime + ';base64,' + file.data;
    list.append(image);
    list.append(button('使用系統預設應用打開', () => fileOperation('open', file)), button('另存附件', () => fileOperation('saveAsset', file)));
  });
}

function bindAssetEvents(root, draftMaker) {
  root.addEventListener('click', (event) => {
    const tag = event.target.closest('[data-asset]');
    if (tag) { event.preventDefault(); openAsset(tag); }
  });
  root.addEventListener('contextmenu', (event) => {
    const tag = event.target.closest('[data-asset]');
    if (!tag) return;
    event.preventDefault();
    event.stopPropagation();
    const asset = state.assets?.[tag.dataset.asset];
    if (asset) void fileOperation('saveAsset', { ...asset, name: tag.dataset.name || asset.name });
  }, true);
  root.addEventListener('paste', async (event) => {
    if (!event.clipboardData.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    const draft = draftMaker();
    const files = [...event.clipboardData.files].filter((file) => file.size <= 30 * 1024 * 1024);
    const assets = await Promise.all(files.map(async (file) =>
      fileOperation('assetFrom', { name: file.name, bytes: await file.arrayBuffer() })));
    insertAssets(assets.filter(Boolean), draft);
  }, true);
}

function showTrash() {
  openAction('回收站', (list, dialog) => {
    const trashed = state.notes.filter((note) => note.deletedAt);
    for (const note of trashed) list.append(button(tr('恢復 · ') + displayTitle(note), () => {
      for (const placement of note.removedPlacements ?? []) {
        const peer = state.notes.find((item) => item.id === placement.noteId);
        if (peer && !peer.blocks.some((block) => block.id === placement.blocks[0].id) && !insertGroup(peer, placement)) {
          const fallback = { ...placement, parent: undefined, before: undefined, after: undefined, index: peer.blocks.length,
            blocks: placement.blocks.map((block) => ({ ...block, depth: block.depth - placement.blocks[0].depth })) };
          insertGroup(peer, fallback);
        }
      }
      delete note.removedPlacements;
      delete note.alias;
      delete note.deletedAt;
      synchronize(state.notes, note);
      dialog.close();
      switchNote(note);
      renderLibrary();
      renderBookmarks();
      refreshPanes();
      scheduleSave();
    }));
    if (!trashed.length) list.textContent = tr('回收站為空。');
    else list.append(button('清空回收站', async () => {
      if (!window.confirm(tr('永久刪除資源回收筒內的筆記及其歷史版本（{n} 篇）？', {n:trashed.length}))) return;
      const deleted = new Set(trashed.map((note) => note.id));
      state.notes = liveNotes();
      for (const id of deleted) delete state.history[id];
      state.bookmarks = (state.bookmarks ?? []).filter((item) => !deleted.has(item.noteId));
      const used = usedAssets(state);
      const unused = Object.keys(state.assets ?? {}).filter((id) => !used.has(id));
      for (const id of unused) delete state.assets[id];
      dialog.close();
      refreshRelations();
      renderBookmarks();
      if (await saveNow()) {
        try { await api.purge(unused); }
        catch (error) { status(tr('筆記已清除，清理恢復副本或附件緩存失敗。') + tr(error.message), true); }
      }
    }));
  });
}

function renameNote(note) {
  const input = document.createElement('input');
  input.id = 'note-rename-title';
  input.setAttribute('aria-label', tr('筆記標題'));
  input.maxLength = 200;
  input.value = note.title;
  openAction('重新命名', (list, dialog) => {
    const form = document.createElement('form');
    const submit = document.createElement('button');
    submit.textContent = tr('儲存');
    form.append(input, submit);
    form.onsubmit = event => {
      event.preventDefault();
      if (!input.value.trim()) return;
      note.title = input.value.trim();
      dialog.close();
      refreshRelations();
      renderLibrary();
      refreshPanes();
      renderBookmarks();
      scheduleSave();
    };
    list.append(form);
  });
  input.select();
}

function openNoteActions(note) {
  openAction(displayTitle(note), (list, dialog) => {
    list.append(button('重新命名', () => renameNote(note)));
    if (note.type === 'note') {
    const label = document.createElement('label'); label.textContent = tr('資料夾'); const select = document.createElement('select'); select.id = 'note-folder'; select.add(new Option(tr('未分類'), '')); for (const folder of (state.folders ?? []).filter(f => !f.deleted)) select.add(new Option(folder.title, folder.id)); select.value = note.folderId ?? ''; select.onchange = () => { note.folderId = select.value; scheduleSave(); renderLibrary(); }; label.append(select); list.append(label);
    }
    list.append(button('在新列打開', () => { dialog.close(); addPane(note); }),
      button('添加筆記書籤', () => { dialog.close(); addBookmark(note); }),
      button('移到回收站', () => { dialog.close(); trashNote(note); }));
  }, true);
}

function trashNote(note) {
  if (!window.confirm(tr('將「{name}」移到回收站？', {name:displayTitle(note)}))) return;
  leaveActive();
  for (const pane of [...panes]) if (pane.note === note) closePane(pane);
  if (note.type === 'journal') {
    note.removedPlacements = [];
    for (const root of note.blocks.filter((block) => block.groupId)) {
      for (const peer of state.notes) {
        if (peer.type !== 'note') continue;
        const target = peer.blocks.find((block) => block.groupId === root.groupId);
        if (!target) continue;
        note.removedPlacements.push(captureGroup(peer, target));
        removeSubtree(peer, target);
      }
    }
  }
  delete note.alias;
  note.deletedAt = new Date().toISOString();
  let target = liveNotes().find((item) => item !== note);
  if (!target) {
    target = createNote('journal');
    state.notes.push(target);
    state.currentJournalId = target.id;
  }
  if (note === activeNote) switchNote(target);
  else redrawActive();
  returnStack.length = 0;
  $('return-link').disabled = true;
  refreshRelations();
  renderLibrary();
  renderBookmarks();
  scheduleSave();
}

function dataMenu() {
  openAction('資料與匯出', (list, dialog) => {
    const encoder = new TextEncoder();
    const total = encoder.encode(JSON.stringify(state)).length;
    const format = (bytes) => bytes >= 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : (bytes / 1024).toFixed(1) + ' KB';
    const summary = document.createElement('p');
    summary.textContent = tr('本機資料大小：約 {size}').replace('{size}', format(total));
    list.append(summary);
    if (!api.mobile) list.append(button('打開資料資料夾', () => fileOperation('directory')));
    async function restore(backup) {
      if(!backup||!await reviewImport(backup,state))return;
      if(deviceSync.busy?.()) {window.alert(tr('同步中，請稍後再匯入。'));return;}
      leaveActive();
      clearTimeout(saveTimer);
      try {
        const {syncCheckpoint,...copy} = backup;
        await api.save(state);
        await api.save(copy,'import');
      } catch(error) { window.alert(tr(error.message));scheduleSave();return; }
      api.reload();
    }
    list.append(button('匯出三板塊備份', async () => {
      leaveActive();
      const { syncCheckpoint, ...backup } = state;
      if (await fileOperation('exportData', backup)) status('已匯出備份');
    }), button('匯入三板塊備份', async () => restore(await fileOperation('importData'))));
    const local=button('還原自動備份',async()=>{
      const keys=await fileOperation('restoreLocal');
      if(!keys)return;
      openAction('還原自動備份',items=>{
        if(!keys.length)items.append(tr('尚無自動備份'));
        for(const key of keys) {
          const name=key.split('/').pop();
          items.append(button(name==='before-import'?tr('上次匯入前'):name,async()=>restore(await fileOperation('readLocal',key))));
        }
      });
    });
    local.id='local-copies';
    list.append(local);
    for(const [all,label] of [[false,'匯出目前筆記為 Markdown'],[true,'匯出全部筆記為 Markdown']]) {
      const exportButton=button(label,async()=>{
        leaveActive();
        const notes=all ? liveNotes() : [activeNote];
        const payload={name:all?'Oligarchy':displayTitle(activeNote),content:markdown(notes)};
        if(await fileOperation('markdown',payload)) status('已匯出 Markdown');
      });
      exportButton.id=all?'markdown-all':'markdown-one';
      list.append(exportButton);
    }
    if (!api.mobile) list.append(button('匯出當前筆記為 Word', async () => {
      const note = activeNote;
      if (await fileOperation('docx', await downloadDocument(state, note, api.file))) status('已匯出 Word 文檔');
    }));
  });
}

const deviceSync = demo ? offline : mountSync({
  report: status,
  request: payload => api.syncRequest(payload),
  getSnapshot() {
    for (const pane of panes) {
      pane.editor.flush();
      synchronize(state.notes, pane.note);
    }
    leaveActive();
    return snapshot(state);
  },
  getCheckpoint: () => state?.syncCheckpoint,
  async persist(next, checkpointData) {
    if (!sameSnapshot(snapshot(state), next)) {
      for (const pane of [...panes]) closePane(pane);
      activeNote = null;
      returnStack.length = 0;
      $('return-link').disabled = true;
      applySnapshot(state, next);
      state.settings.theme = activeAppearancePreset()?.mode ?? state.settings.theme;
      setTheme(state.settings.theme);
      renderAppearancePresets();
      const note = liveNotes().find(item => item.id === state.activeNoteId) ?? liveNotes()[0];
      if (note) switchNote(note);
      else addNote('journal');
      renderBookmarks();
      ledger?.refresh();
    }
    state.syncCheckpoint = checkpointData;
    tasks?.recordDailyTasks();
    if (!await saveNow()) throw new Error('雲端資料已處理，但本機儲存失敗。請先重試儲存。');
  }
});

function applyHeadingSizes() {
  for (const [level, defaultSize] of Object.entries(headingDefaults)) {
    document.documentElement.style.setProperty('--heading-' + level, (state.settings.headingSizes?.[level] ?? defaultSize) + 'px');
  }
}

const genericAppearanceFonts = ['sans-serif', 'serif', 'monospace'];
let systemFonts;
function fillAppearanceFonts() {
  const select = $('appearance-font');
  const selected = appearanceFont();
  const families = new Set([...(systemFonts ?? []), ...(state.fonts ?? []).map(entry => entry.family)]);
  if (typeof selected === 'string' && selected && !genericAppearanceFonts.includes(selected)) families.add(selected);
  select.replaceChildren(new Option(tr('使用預設字型'), ''),
    ...genericAppearanceFonts.map((font, index) => new Option(tr(['無襯線', '襯線', '等寬'][index]), font)),
    ...[...families].sort((a, b) => a.localeCompare(b)).map(name => new Option(name, name)));
  select.value = typeof selected === 'string' ? selected : '';
}

async function loadFonts() {
  for (const item of state.fonts ?? []) {
    const asset = state.assets?.[item.id];
    if (!asset || [...document.fonts].some((face) => face.family === item.family)) continue;
    try {
      const face = new FontFace(item.family, Uint8Array.from(atob(asset.data), (character) => character.charCodeAt(0)));
      document.fonts.add(await face.load());
    } catch (error) { console.warn(error); }
  }
  systemFonts ??= await fileOperation('fonts') ?? [];
  fillAppearanceFonts();
}

function addColors(toolbar, controller) {
  const palette = [['紅', '#e65a62'], ['橙', '#df8a43'], ['綠', '#459365'], ['藍', '#4387d1'], ['紫', '#ad78d2']];
  const trigger = button('顏色', () => panel.togglePopover(), '文字顏色');
  trigger.onmousedown = (event) => event.preventDefault();
  const panel = document.createElement('div');
  panel.popover = 'auto';
  panel.className = 'format-popover';
  const color = document.createElement('input');
  color.type = 'color';
  color.setAttribute('aria-label', tr('自定義文字顏色'));
  color.onchange = () => { panel.hidePopover(); controller.format('foreColor', color.value); };
  panel.append(color);
  for (const [label, value] of palette) {
    const swatch = button(label, () => { panel.hidePopover(); controller.format('foreColor', value); }, tr(label));
    swatch.className = 'color-swatch';
    swatch.style.setProperty('--swatch', value);
    swatch.onmousedown = (event) => event.preventDefault();
    panel.append(swatch);
  }
  positionPopover(trigger, panel);
  toolbar.append(trigger, panel);
}

function positionPopover(trigger, panel) {
  panel.addEventListener('beforetoggle', (event) => {
    if (event.newState !== 'open') return;
    const rect = trigger.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - 350)) + 'px';
    panel.style.top = Math.min(rect.bottom + 4, innerHeight - 140) + 'px';
  });
}

function shortenEnglishControls(container, labels) {
  if (locale !== 'en') return;
  for (const control of container.querySelectorAll('button, select')) {
    const label = control.tagName === 'SELECT' ? control.options[0] : control;
    const full = label?.textContent.trim();
    if (!Object.hasOwn(labels, full)) continue;
    control.title ||= full;
    if (!control.hasAttribute('aria-label')) control.setAttribute('aria-label', full);
    label.textContent = labels[full];
  }
}

function compactToolbar(toolbar) {
  shortenEnglishControls(toolbar, {
    'Paragraph': 'Style',
    'Format painter': 'Painter',
    'Insert link': 'Link',
    'Entry actions': 'Entry',
    'Topic alias': 'Alias',
    'Filter by writing date': 'Dates',
    'Attach file': 'Attach',
  });
  const controls = [...toolbar.children].filter((item) => !item.hidden && !item.hasAttribute('popover'));
  const keep = new Set(['顏色', '插入引用'].map(tr));
  const panel = document.createElement('div');
  panel.popover = 'auto';
  panel.className = 'format-popover toolbar-more';
  const more = button('更多 ▾', () => panel.togglePopover());
  more.hidden = true;
  more.onmousedown = (event) => event.preventDefault();
  positionPopover(more, panel);
  toolbar.append(more, panel);
  const observer = new ResizeObserver(() => {
    const compact = toolbar.clientWidth < 935;
    if (more.hidden === !compact) return;
    more.hidden = !compact;
    if (!compact && panel.matches(':popover-open')) panel.hidePopover();
    for (const control of controls) {
      if (compact && !['find-toggle','link-entry'].includes(control.id) && !keep.has(control.title) && !keep.has(control.textContent.trim())) panel.append(control);
      else toolbar.insertBefore(control, more);
    }
  });
  observer.observe(toolbar);
  return observer;
}

function addBookmark(note, block) {
  openAction('添加書籤', (list, dialog) => {
    const field = document.createElement('input');
    field.value = block ? text(block).trim().slice(0, 24) : displayTitle(note);
    field.setAttribute('aria-label', tr('書籤名稱'));
    const apply = () => {
      const name = field.value.trim();
      if (!name) return;
      (state.bookmarks ??= []).push({ id: crypto.randomUUID(), noteId: note.id, blockId: block?.id, name });
      $('bookmark-bar').hidden = false;
      state.settings.bookmarks = true;
      renderBookmarks();
      scheduleSave();
      dialog.close();
    };
    field.onkeydown = (event) => { if (event.key === 'Enter' && !event.isComposing) apply(); };
    list.append(field, button('儲存書籤', apply));
  });
}

function goBookmark(bookmark, newPane = false) {
  const note = liveNotes().find((item) => item.id === bookmark.noteId);
  if (!note) return;
  const block = note.blocks.find((item) => item.id === bookmark.blockId);
  if (bookmark.blockId && !block) { window.alert(tr('書籤所指的條目已刪除。')); return; }
  if (newPane) { addPane(note, block?.id); return; }
  if (focusedPane) setPane(focusedPane, note, block?.id);
  else switchNote(note, block?.id);
}

function renderBookmarks() {
  const bar = $('bookmark-bar');
  const entries = (state.bookmarks ?? []).filter((bookmark) => liveNotes().some((note) => note.id === bookmark.noteId));
  bar.replaceChildren();
  let dragging;
  for (const bookmark of entries) {
    const tag = button(bookmark.name, () => goBookmark(bookmark), bookmark.name, true);
    tag.draggable = true;
    tag.oncontextmenu = (event) => {
      event.preventDefault();
      openAction(bookmark.name, (list, dialog) => {
        const name = document.createElement('input');
        name.value = bookmark.name;
        name.setAttribute('aria-label', tr('書籤名稱'));
        list.append(name, button('重命名', () => {
          if (!name.value.trim()) return;
          bookmark.name = name.value.trim();
          dialog.close();
          renderBookmarks();
          scheduleSave();
        }), button('在新列打開', () => { dialog.close(); goBookmark(bookmark, true); }), button('移除書籤', () => {
          state.bookmarks = state.bookmarks.filter((item) => item !== bookmark);
          dialog.close();
          renderBookmarks();
          scheduleSave();
        }));
      });
    };
    tag.ondragstart = (event) => { dragging = bookmark; event.dataTransfer.setData('text/plain', bookmark.id); };
    tag.ondragover = (event) => { if (dragging) event.preventDefault(); };
    tag.ondrop = (event) => {
      if (!dragging || dragging === bookmark) return;
      event.preventDefault();
      state.bookmarks.splice(state.bookmarks.indexOf(dragging), 1);
      state.bookmarks.splice(state.bookmarks.indexOf(bookmark), 0, dragging);
      renderBookmarks();
      scheduleSave();
    };
    bar.append(tag);
  }
  if (!entries.length) bar.append(button('添加當前筆記書籤', () => addBookmark(activeNote)));
  requestAnimationFrame(() => fitBookmarks());
}

function fitBookmarks() {
  const bar = $('bookmark-bar');
  if (bar.hidden || !bar.clientWidth) return;
  bar.querySelector('[data-bookmark-more]')?.remove();
  const buttons = [...bar.querySelectorAll('button')];
  for (const item of buttons) item.hidden = false;
  const widths = buttons.map((item) => item.getBoundingClientRect().width + 6);
  if (widths.reduce((sum, width) => sum + width, 20) <= bar.clientWidth) return;
  const extra = [];
  let used = 20;
  for (const [index, item] of buttons.entries()) {
    used += widths[index];
    if (used + 72 > bar.clientWidth) { item.hidden = true; extra.push(item); }
  }
  const more = button('更多', () => openAction('更多書籤', (list, dialog) => {
    for (const item of extra) {
      const row = button(item.textContent, () => { dialog.close(); item.click(); });
      row.oncontextmenu = (event) => item.oncontextmenu?.(event);
      list.append(row);
    }
  }));
  more.dataset.bookmarkMore = '';
  bar.append(more);
}

function panePosition(pane) {
  if (!pane.note) return null;
  const top = pane.scroll.getBoundingClientRect().top;
  const row = [...pane.root.querySelectorAll('.editor-row:not([hidden])')].find((item) => item.getBoundingClientRect().bottom > top);
  return { top: pane.scroll.scrollTop, id: row?.dataset.blockId, offset: row ? row.getBoundingClientRect().top - top : 0 };
}

function renderPane(pane, target, position) {
  pane.editor.setDocument(pane.note, { indents: state.settings.indents, folded: pane.folded.get(pane.note.id) ?? [] });
  hydrateAssets(pane.root);
  hydrateReferences(pane.root);
  if (target) { pane.editor.focusBlock(target); return; }
  pane.scroll.scrollTop = 0;
  if (!position) return;
  const row = position.id && pane.root.querySelector('[data-block-id="' + CSS.escape(position.id) + '"]:not([hidden])');
  pane.scroll.scrollTop = row ? row.getBoundingClientRect().top - pane.scroll.getBoundingClientRect().top - position.offset : position.top;
}

function setPane(pane, note, target) {
  if (pane.note) {
    pane.editor.flush();
    synchronize(state.notes, pane.note);
    pane.positions.set(pane.note.id, panePosition(pane));
  }
  pane.note = note;
  pane.select.value = note.id;
  renderPane(pane, target, pane.positions.get(note.id));
  scheduleSave();
}

function refreshPanes(source) {
  for (const pane of panes) {
    const note = pane.note;
    const options = liveNotes();
    const signature = JSON.stringify(options.map((item) => [item.id, item.title]));
    if (pane.options !== signature) {
      pane.options = signature;
      pane.select.replaceChildren(...options.map((item) => new Option(displayTitle(item), item.id)));
      pane.select.value = note.id;
    }
    if (pane === source) continue;
    if (!pane.editor.refreshFromModel(note)) renderPane(pane, null, panePosition(pane));
    else {
      hydrateAssets(pane.root);
      hydrateReferences(pane.root);
    }
  }
}

function closePane(pane) {
  pane.toolbarObserver?.disconnect();
  pane.editor.flush();
  synchronize(state.notes, pane.note);
  panes.splice(panes.indexOf(pane), 1);
  pane.element.remove();
  if (focusedPane === pane) selectPane(null);
  $('extra-panes').hidden = !panes.length;
  scheduleSave();
}

function addPane(note = activeNote, target) {
  const element = document.createElement('section');
  element.className = 'document parallel-pane';
  const header = document.createElement('div');
  header.className = 'document-head';
  const select = document.createElement('select');
  select.setAttribute('aria-label', tr('選擇本列筆記'));
  select.append(...liveNotes().map((item) => new Option(displayTitle(item), item.id)));
  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  const scroll = document.createElement('div');
  scroll.className = 'scroll-pane';
  const root = document.createElement('div');
  root.className = 'editor-shell';
  scroll.append(root);
  const pane = { element, select, scroll, root, positions: new Map(), folded: new Map() };
  const change = () => {
    const before = pane.note === activeNote ? null : JSON.stringify(activeNote.blocks);
    synchronize(state.notes, pane.note);
    if (before === null || before !== JSON.stringify(activeNote.blocks)) {
      if (!editor.refreshFromModel(activeNote)) {
        readPosition();
        editor.setDocument(activeNote, { indents: state.settings.indents, folded: activeNote.folded });
        restorePosition(activeNote.position);
      }
    }
    refreshRelations();
    hydrateAssets(root);
    hydrateReferences(root);
    refreshPanes(pane);
    refreshSearch();
    scheduleSave();
  };
  pane.editor = createEditor({ container: root, toolbar, onChange: change, removeEmptyGroup, onBlur: reclassify,
    onComplete(block) {
      if (!reclassify(pane.note, block) && pane.note.type === 'journal') collect(block, true, pane.note);
      refreshPanes(pane);
      scheduleSave();
    },
    onTime: (block) => openTimeDialog(block, pane.note),
    onFocus: () => { selectPane(pane); },
    onFold(id, collapsed) {
      const current = new Set(pane.folded.get(pane.note.id));
      if (collapsed) current.add(id); else current.delete(id);
      pane.folded.set(pane.note.id, current);
    },
  });
  addColors(toolbar, pane.editor);
  const reference = button('插入引用', () => chooseReference('', makeReferenceDraft('', root)));
  reference.onmousedown = (event) => event.preventDefault();
  const attach = button('插入附件', async () => {
    const draft = makeReferenceDraft('', root);
    if (draft) insertAssets(await fileOperation('pick'), draft);
  });
  attach.onmousedown = (event) => event.preventDefault();
  toolbar.append(reference, attach);
  pane.toolbarObserver = compactToolbar(toolbar);
  select.onchange = () => setPane(pane, liveNotes().find((item) => item.id === select.value));
  header.append(select, button('關閉本列', () => closePane(pane)));
  element.append(header, toolbar, scroll);
  $('extra-panes').hidden = false;
  $('extra-panes').append(element);
  panes.push(pane);
  selectPane(pane);
  setPane(pane, note, target);
  bindAssetEvents(root, () => makeReferenceDraft('', root));
  root.addEventListener('click', (event) => {
    const id = event.target.closest('[data-reference]')?.dataset.reference ?? keywordAt(root, event)?.id;
    if (window.getSelection()?.type === 'Range' && !event.target.closest('[data-reference]')) return;
    if (!id) return;
    const destination = referenceTarget(id);
    if (destination) {
      event.preventDefault();
      returnStack.push({ pane, note: pane.note, position: panePosition(pane) });
      $('return-link').disabled = false;
      setPane(pane, destination.note, destination.block.id);
    }
  });
}

function installState(next) {
  state = next;
  for (const note of state.notes) if (note.deletedAt) delete note.alias;
  unpackSyncData(state);
  state.settings ??= {};
  pruneKeywords();
  state.settings.indents ??= defaultIndents;
  state.settings.theme ??= 'dark';
  if (demo) state.settings.layout = previewLayout();
  applyLayout(state.settings.layout);
  state.history ??= {};
  state.bookmarks ??= [];
  let note = liveNotes().find((item) => item.id === state.activeNoteId) ?? liveNotes()[0];
  if (!note) {
    note = createNote('journal');
    state.notes.push(note);
    state.currentJournalId = note.id;
  }
  setTheme(state.settings.theme);
  renderAppearancePresets();
  applyHeadingSizes();
  setSidebar(window.innerWidth > 710);
  switchNote(note);
  setOutline(Boolean(state.settings.outline), false);
  $('bookmark-bar').hidden = !state.settings.bookmarks;
  renderBookmarks();
  void loadFonts();
  tasks?.recordDailyTasks();
}

const onboarding = experience({
  api, getState: () => state,
  async save() {
    for (const pane of panes) { pane.editor.flush(); synchronize(state.notes, pane.note); }
    leaveActive();
    return saveNow();
  },
  show(section) {
    if (!$('ledger-panel').hidden) $('close-ledger').click();
    tasks.close();
    if (section === 'tasks') tasks.open();
    else if (section === 'ledger') ledger.open();
    else if (section === 'notes') $('today').click();
  },
  openNote: switchNote,
});

function showAbout() {
  const dialog = $('about');
  $('about-author').textContent = say('開發者','开发者','Developer') + ' · ZhongTianyang0915';
  $('about-license').textContent = tr('僅限非商用。再發布須署名，修改版須說明變更。');
  $('about-repo').onclick = () => api.about('project');
  $('about-release').onclick = () => api.about('releases');
  $('about-version').textContent = '…';
  api.about('version').then(value => { $('about-version').textContent = value; });
  dialog.showModal();
}

function showHelp() {
  const guide = [
    ["日誌與筆記","按「今天」開啟當天日誌，按「跳轉到」選其他日期。要分篇就按「下一篇」。筆記可單獨命名並放進資料夾。"],
    ["編號與編輯","按 Enter 接續編號，Shift+Enter 在條目內換行。Tab 增加縮排，Shift+Tab 減少縮排。Ctrl+Enter 可新增最外層條目。"],
    ["專題歸集","在筆記中設定簡稱「街」，回到日誌輸入「街 河岸散步」並按 Enter。整組內容會出現在該筆記，兩處可同步編輯。"],
    ["引用與書籤","輸入 [[ 搜尋要引用的條目，點選連結前往原文。從條目操作可查看反向連結或加入書籤。"],
    ["待辦","可在任務表單指定日期，預估時長可以留空。任務歷史顯示每日狀態，已停止的日課可在日課歸檔查看。"],
    ["記帳","可補記收支或按週、月、日期範圍分攤。轉帳不影響總餘額。調整餘額時請輸入實際餘額，系統會記下差額。"],
    ["備份與同步","離線就能使用。從資料選單匯出三個板塊的備份，匯入前請先備份本機資料。裝置同步不含附件檔案。"],
    document.querySelector('link[href$="pico.css"]') ?
      [say('寬螢幕操作','宽屏操作','Wide windows'),say('使用寬視窗並排閱讀筆記。其他工具收在「更多」選單。','使用宽窗口并排阅读笔记。其他工具收在“更多”菜单。','Use a wide window to read notes side by side. Choose More for additional tools.')] :
    api.mobile ? ["手機操作","常用按鈕在頂端。按「更多」開啟其他工具，按「篩選」查看搜尋條件。錢包餘額與快捷記帳列可以左右滑動。"] : ["視窗與系統匣","關閉視窗後寡政仍在背景執行。要完全退出，請在通知區域的寡政圖示上按右鍵並選擇退出。"],
  ];

  function showPage(title, sections) {
    openAction(title, (list, dialog) => {
      for (const [label, description] of sections) {
        const heading = document.createElement('strong');
        const paragraph = document.createElement('p');
        heading.textContent = tr(label);
        paragraph.textContent = tr(description);
        list.append(heading, paragraph);
      }
      list.after(button('返回幫助', () => { dialog.close(); showHelp(); }));
    });
  }
  openAction('幫助', (list, dialog) => {
    onboarding.controls(list, dialog);
    list.append(button(say('關於寡政','关于寡政','About Oligarchy'), () => { dialog.close(); showAbout(); }));
    list.append(button('功能指南', () => showPage('功能指南', guide)), button('更新說明', () => showPage('更新說明', [
      [api.mobile ? '0.2.21' : '1.0.43', tr('新增全域搜尋、專注模式、快速新增任務、分攤明細與自動備份。')],
      [api.mobile ? '0.2.20' : '1.0.42','新增獨立示範、分步教學和關於頁面，改善三種介面語言與手機工具列。'],
      ['1.0.17', '任務歷史改為同時顯示多天的唯讀清單。每日保留非日課任務的完成狀態，逾期未完成任務可留在之後的日期。'],
      ['1.0.16', '從日期欄或非日期欄新增任務時排到末尾。新增或移動日期任務後，保留目標日期的畫面位置。'],
      ['1.0.15', '新增選擇性 Supabase 裝置同步，支援筆記正文、引用、待辦、日課及每日可用時長。電腦版可在日曆按星期或逐日批次設定可用時長。'],
      ['1.0.14', '設置中的語言、深淺色與開機啟動改為獨立的下拉選項。'],
      ['1.0.13', '首次使用可選擇介面語言並跟隨新手教程。新增筆記與待辦主導覽、可調寬度的筆記側欄，並集中語言、外觀、開機啟動與格式設置。'],
      ['1.0.12', '多欄任務改為由上到下、再往右排列，拖曳時按卡片上半部或下半部決定插入位置。'],
      ['1.0.11', '將「刪除欄位」移到「添加任務」旁。'],
      ['1.0.10', '待辦新增剩餘時長統計，非日期欄可拖曳排序，立辦、待辦及自訂分類可刪除。重新啟動時恢復縮放，待辦預設顯示未來日期。'],
      ['1.0.9', '改善多列任務拖曳：可依卡片左右半部、欄間與列間空隙定位，插入提示會貼近實際落點。'],
      ['1.0.8', '任務歷史合併日期與非日期紀錄，並保留每日的日課完成情況。日課可拖曳排序。待辦與歷史支援多列顯示，只有日課的日期會從「所有有待辦的日期」略過。'],
      ['1.0.7', '立辦、待辦及自訂分類可直接添加任務，日課欄可直接新增日課。移除立辦及待辦的「選取任務」按鈕。'],
      ['1.0.6', '修正自訂分類欄內的拖曳排序，任務會儲存到拖曳指定的位置。'],
      ['1.0.5', '日期欄、立辦、待辦與自訂分類可互相拖動。移入非日期欄會清除排定日期，日課獨立。'],
      ['1.0.4', '新增日課、日課歸檔及日期任務歷史。日課估時會計入每日可用時長與自動排序。自訂分類可拖入任務並保留原日期。'],
      ['1.0.3', '頂欄的「昨天」改為「跳轉到指定日期」，可開啟任意日期的日誌。'],
      ['1.0.2', '待辦新增自動排序。依原有任務順序及每日可用時長重新安排有估時的未完成單次任務，未估時與無日期任務保留原位。'],
      ['1.0.1', '待辦自適應視圖依視窗高度增加日期列，日期旁顯示星期。任務拖曳會標示目標欄和插入位置，拖到任務上方可插到最前面。預期時長提供 15、30、60、120 分鐘快捷選項。任務表單可按 Enter 儲存並保持開啟，描述欄仍可換行。快速選單可確認後刪除任務。'],
      ['1.0.0', '修正完全空白的同步條目仍無法刪除的問題。'],
      ['1.7.2', '可用 Backspace 刪除空白編號；空白父條目下的子條目會提升一級並保留內容。'],
      ['1.7.0', '新增繁體中文、簡體中文與英文切換，並在自動啟動按鈕顯示目前狀態。'],
      ['1.6.0', '待辦新增自適應未來日期與所有有待辦的日期。多欄標示作用欄，搜尋顯示命中摘要，刪除確認顯示範圍。'],
      ['1.5.0', '應用改名為「寡政」。窄視窗工具列可收合，大綱標示閱讀位置，待辦卡片新增快速操作。'],
      ['1.4.0', '修復折疊及日期導覽圖示。立辦和待辦支援批次刪除。縮短重複期限會保留已完成記錄。可在幫助設定登入 Windows 時自動啟動。'],
      ['1.3.0', '介面統一為繁體中文。無日期任務預設放入「立辦」，可拖到「待辦」或指定日期。預期時長可一鍵填入 60、30 或 15 分鐘。'],
      ['1.2.0', '待辦新增未來十天視圖和已完成的非日期任務入口。任務按是否填寫預期時長顯示不同標記，可刪除一次性任務或單次重複任務。修復任務過多時卡片溢出。'],
      ['1.1.1', '更換磨損更明顯的黑色舊書圖標。刪除條目會同時刪除其關鍵詞；整篇筆記進入回收站時，關鍵詞隨筆記保留，恢復後重新生效。'],
      ['1.1.0', '修復空白編號的 Backspace 刪除，帶「關閉」按鈕的彈窗支持點外部關閉。'],
      ['早期預覽版 1.0', '加入歷史、回收站、附件、備份、待辦時長、Word 匯出、多欄、書籤、字體設置和關鍵詞引用。更換黑色舊書圖標，加入整窗縮放、緊湊字體選擇、顏色彈層、格式刷、功能指南和更新說明。重新布置待辦返回鍵及右上角按鈕。更新專題刪除和歷史歸集位置恢復規則。'],
    ])));
  });
}

function bindEvents() {
  const tool = $('toolbar');
  const reference = button('插入引用', () => chooseReference());
  reference.id = 'link-entry';
  reference.onmousedown = (event) => event.preventDefault();
  const alias = button('專題簡稱', configureAlias);
  alias.id = 'topic-alias';
  alias.title = say('用簡稱將日誌條目連結到這篇筆記','用简称把日记条目链接到这篇笔记','Link journal entries to this note using a short name');
  const dates = button('按寫作日期篩選', filterTopicDates);
  dates.id = 'topic-dates';
  const actions=button('條目操作',blockActions);
  actions.id='entry-options';
  tool.append(reference, actions, alias, dates);
  addColors(tool, editor);
  const attach = button('插入附件', async () => {
    const draft = makeReferenceDraft();
    if (!draft) { window.alert(tr('請先把光標放在要插入附件的條目中。')); return; }
    insertAssets(await fileOperation('pick'), draft);
  });
  attach.onmousedown = (event) => event.preventDefault();
  attach.id='attach-entry';
  tool.append(attach, $('find-toggle'), $('outline-toggle'), button('⋯', () => openNoteActions(activeNote), '筆記操作'));
  if (api.mobile) {
    for (const [label, direction] of [['減少縮進', -1], ['增加縮進', 1]]) {
      const control = button(label, () => editor.changeActiveDepth(direction));
      control.onmousedown = event => event.preventDefault();
      tool.append(control);
    }
  }
  compactToolbar(tool);
  const menu = document.querySelector('.app-bar .spacer');
  const addPaneButton = button('新增列', () => addPane());
  addPaneButton.id = 'add-pane';
  if (api.mobile) addPaneButton.classList.add('mobile-add-pane');
  menu.before(addPaneButton);
  const help = button('幫助', showHelp), sync = button('同步', deviceSync.run), data = button('資料與匯出', dataMenu);
  help.id='help-menu'; sync.id='sync-now'; data.id='data-menu';
  sync.disabled = data.disabled = attach.disabled = demo;
  $('settings').after(help, sync, data);
  $('settings-about').onclick = showAbout;
  shortenEnglishControls(document.querySelector('.notes-app-bar'), {
    'Back up, import & export': api.mobile ? 'Data' : 'Back up, import & export',
  });
  $('settings-sync').onclick = () => { settingsDialog.close(); deviceSync.open(); };
  $('trash').onclick = showTrash;
  $('bookmarks-toggle').onclick = () => {
    $('bookmark-bar').hidden = !$('bookmark-bar').hidden;
    state.settings.bookmarks = !$('bookmark-bar').hidden;
    fitBookmarks();
    scheduleSave();
  };
  window.addEventListener('resize', fitBookmarks);
  editorRoot.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('.editor-date, .editor-heading, .editor-item');
    if (!row || event.target.closest('[data-asset]')) return;
    const block = activeNote.blocks.find((item) => item.id === row.dataset.blockId);
    if (!block || (block.kind === 'item' && !event.shiftKey)) return;
    event.preventDefault();
    event.stopPropagation();
    addBookmark(activeNote, block);
  }, true);
  bindAssetEvents(editorRoot, makeReferenceDraft);
  tasks = mountTasks({ getState: () => state, save: scheduleSave, button, mobile: api.mobile });
  $('return-link').onclick = returnFromLink;
  ledger = mountLedger({ getState: () => state, save: scheduleSave,
    exportCsv: csv => fileOperation('exportLedger', csv) });
  $('open-ledger').onclick = ledger.open;
  $('tasks-ledger').onclick = () => { $('close-tasks').click(); ledger.open(); };
  let draggedGroup;
  editorRoot.addEventListener('dragstart', (event) => {
    const handle = event.target.closest('.editor-number[draggable=true]');
    if (!handle || activeNote.type !== 'note') return;
    draggedGroup = activeNote.blocks.find((block) => block.id === handle.closest('.editor-row').dataset.blockId);
    if (!draggedGroup?.groupId) return;
    event.dataTransfer.setData('application/x-siji-group', draggedGroup.id);
    event.dataTransfer.effectAllowed = 'move';
  });
  editorRoot.addEventListener('dragover', (event) => {
    if (!draggedGroup || !event.target.closest('.editor-item')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  });
  editorRoot.addEventListener('drop', (event) => {
    if (!draggedGroup) return;
    event.preventDefault();
    const row = event.target.closest('.editor-item');
    const target = activeNote.blocks.find((block) => block.id === row?.dataset.blockId);
    const owner = target && linkedRoot(activeNote, target);
    if (target) movePlacement(draggedGroup, owner ?? target, true);
    draggedGroup = null;
  });
  editorRoot.addEventListener('focusin',()=>requestAnimationFrame(()=>{if(activeNote)refreshRelations()}));
  editorRoot.addEventListener('dragend', () => { draggedGroup = null; });
  editorRoot.addEventListener('input', (event) => {
    if (event.isComposing) return;
    routeMessage = '';
    refreshRelations();
    suggestReference();
  });
  editorRoot.addEventListener('click', (event) => {
    const link = event.target.closest('[data-reference]');
    const keyword = link ? null : keywordAt(editorRoot, event);
    if (!link && (!keyword || window.getSelection()?.type === 'Range')) return;
    event.preventDefault();
    $('reference-preview').hidden = true;
    const target = referenceTarget(link?.dataset.reference ?? keyword.id);
    if (target) jumpTo(target.note, target.block);
  });
  editorRoot.addEventListener('pointerover', (event) => {
    const link = event.target.closest('[data-reference]');
    if (!link) return;
    const preview = $('reference-preview');
    const target = referenceTarget(link.dataset.reference);
    const rect = link.getBoundingClientRect();
    const lineBudget = Math.max(3, Math.min(12, Math.floor(Math.max(rect.top, innerHeight - rect.bottom) / 24) - 1));
    const body = target ? text(target.block) : tr('目標已刪除');
    const displayed = body.split('\n').slice(0, lineBudget).join('\n').slice(0, lineBudget * 28);
    const children = target ? subtree(target.note, target.block).slice(1)
      .filter((block) => block.depth === target.block.depth + 1) : [];
    const remaining = Math.max(0, lineBudget - Math.max(displayed.split('\n').length, Math.ceil(displayed.length / 26)));
    const snippets = children.slice(0, remaining).map((block, index) => (index + 1) + '. ' +
      text(block).replace(/\s+/g, ' ').slice(0, 26) + (text(block).length > 26 ? '…' : ''));
    preview.textContent = [displayed + (displayed.length < body.length ? '…' : ''), ...snippets].join('\n');
    preview.hidden = false;
    preview.style.left = Math.max(6, Math.min(rect.left, innerWidth - preview.offsetWidth - 6)) + 'px';
    preview.style.top = (rect.bottom + preview.offsetHeight + 8 < innerHeight ? rect.bottom + 5 : Math.max(6, rect.top - preview.offsetHeight - 5)) + 'px';
  });
  editorRoot.addEventListener('pointerout', (event) => {
    if (event.target.closest('[data-reference]')) $('reference-preview').hidden = true;
  });
  document.addEventListener('pointermove', (event) => {
    const root = [editorRoot, ...panes.map((pane) => pane.root)].find((item) => item.contains(event.target));
    const match = root && !event.buttons && keywordAt(root, event);
    const preview = $('reference-preview');
    if (!match) {
      if (preview.dataset.keyword) preview.hidden = true;
      delete preview.dataset.keyword;
      return;
    }
    if (!preview.hidden && preview.dataset.keyword === match.id) return;
    const target = referenceTarget(match.id);
    if (!target) return;
    preview.dataset.keyword = match.id;
    preview.textContent = text(target.block).slice(0, 280);
    preview.hidden = false;
    preview.style.left = Math.max(6, Math.min(event.clientX, innerWidth - preview.offsetWidth - 6)) + 'px';
    preview.style.top = Math.max(6, Math.min(event.clientY + 16, innerHeight - preview.offsetHeight - 6)) + 'px';
  });
  $('today').onclick = () => openJournalDate(localDate());
  $('journal-date-jump').onclick = () => openAction('跳轉到指定日期', (list, dialog) => {
    const date = document.createElement('input');
    date.type = 'date';
    date.required = true;
    date.value = localDate();
    date.setAttribute('aria-label', tr('日誌日期'));
    const jump = () => {
      if (!date.reportValidity()) return;
      dialog.close();
      openJournalDate(date.value);
    };
    date.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        jump();
      }
    });
    list.append(date, button('跳轉', jump));
  });
  $('new-journal').onclick = () => addNote('journal');
  $('new-note').onclick = () => addNote('note');
  $('sidebar-toggle').onclick = () => setSidebar($('sidebar').hidden);
  bindSidebarResize();
  $('outline-toggle').onclick = () => setOutline($('outline-panel').hidden);
  $('outline-close').onclick = () => setOutline(false);
  $('find-toggle').onclick = () => setFind($('find-bar').hidden);
  $('find-close').onclick = () => setFind(false);
  $('find-prev').onclick = () => moveMatch(-1);
  $('find-next').onclick = () => moveMatch(1);
  localSearch.oninput = () => runFind(true);
  localSearch.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) moveMatch(event.shiftKey ? -1 : 1);
    if (event.key === 'Escape') setFind(false);
  };
  librarySearch.oninput = renderLibrary;
  $('theme').onchange = (event) => {
    delete state.settings.appearancePresetId;
    state.settings.theme = event.target.value;
    setTheme(state.settings.theme);
    renderAppearancePresets();
    scheduleSave();
  };
  $('appearance-font').onchange = event => {
    const preset = activeAppearancePreset();
    if (preset) preset.font = event.target.value;
    else (state.settings.appearanceFonts ??= {})[state.settings.theme] = event.target.value;
    setTheme(state.settings.theme);
    scheduleSave();
  };
  $('appearance-preset').onchange = event => {
    state.settings.appearancePresetId = event.target.value;
    const preset = activeAppearancePreset();
    if (preset) state.settings.theme = preset.mode;
    if (preset?.layout) {
      state.settings.layout = layoutOptions(preset.layout);
      applyLayout(state.settings.layout);
    }
    setTheme(state.settings.theme);
    renderAppearancePresets();
    $('appearance-preset-status').textContent = '';
    scheduleSave();
  };
  $('appearance-preset-save').onclick = () => {
    const name = $('appearance-preset-name').value.trim();
    const status = $('appearance-preset-status');
    if (!name) {
      status.textContent = tr('請輸入預設名稱。');
      $('appearance-preset-name').focus();
      return;
    }
    const presets = appearancePresets();
    const active = activeAppearancePreset();
    if (presets.some(item => item.name === name && item !== active)) {
      status.textContent = tr('已有同名的外觀預設。');
      return;
    }
    const next = { id: active?.name === name ? active.id : crypto.randomUUID(), name,
      layout: layoutOptions(state.settings.layout),
      mode: state.settings.theme, font: appearanceFont() ?? '', colors: { ...matrixColors() } };
    state.settings.appearancePresets = [...presets.filter(item => item.id !== next.id), next];
    state.settings.appearancePresetId = next.id;
    renderAppearancePresets();
    status.textContent = tr('已儲存外觀預設。');
    scheduleSave();
  };
  for (const key of Object.keys(matrixDefaults)) {
    const picker = $('matrix-' + key);
    const hex = $('matrix-' + key + '-hex');
    const update = value => {
      const preset = activeAppearancePreset();
      const colors = preset ? (preset.colors ??= {}) : (state.settings.matrixColors ??= {});
      colors[key] = value;
      previewMatrixColor(key, value);
      scheduleSave();
    };
    const normalize = () => {
      hex.value = picker.value.toUpperCase();
      hex.removeAttribute('aria-invalid');
    };
    picker.oninput = () => { update(picker.value); normalize(); };
    hex.oninput = () => {
      const value = hex.value.replace(/^#/, '');
      if (!/^[\da-f]{6}$/i.test(value)) {
        hex.setAttribute('aria-invalid', 'true');
        return;
      }
      hex.removeAttribute('aria-invalid');
      update('#' + value.toLowerCase());
    };
    hex.onblur = normalize;
    hex.onkeydown = event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      hex.blur();
    };
  }
  $('matrix-reset').onclick = () => {
    const preset = activeAppearancePreset();
    if (preset) preset.colors = {};
    else delete state.settings.matrixColors;
    setTheme(state.settings.theme);
    scheduleSave();
  };
  $('settings').onclick = openSettings;
  $('login-start').onchange = (event) => void refreshLoginStart(event.target.value === 'on');
  $('settings-save').onclick = saveSettings;
  timeDialog.addEventListener('close', () => {
    if (timeDialog.returnValue === 'save' && timeBlock) {
      const date = new Date($('written-time').value);
      if (!Number.isNaN(date.valueOf())) {
        timeBlock.writtenAt = date.toISOString();
        synchronize(state.notes, timeNote);
        refreshPanes();
        scheduleSave();
      }
    }
    timeBlock = null;
    timeNote = null;
  });
  scrollPane.addEventListener('scroll', () => {
    if (!$('outline-panel').hidden && !outlineFrame) outlineFrame = requestAnimationFrame(() => {
      outlineFrame = null;
      updateOutlinePosition();
    });
    if (restoringScroll) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      readPosition();
      scheduleSave();
    }, 180);
  }, { passive: true });
  document.addEventListener('keydown', async (event) => {
    if (!event.ctrlKey || event.altKey || event.isComposing) return;
    if (event.key.toLowerCase() === 'f') {
      event.preventDefault();
      setFind(true);
    }
    if (event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (event.repeat) return;
      readPosition();
      if (await saveNow()) {
        await deviceSync.ready;
        deviceSync.run();
      }
    }
  });
}

api.onCloseRequest(async () => {
  if (closing) return;
  if (!state) {
    await api.finishClose();
    return;
  }
  closing = true;
  for (const pane of panes) {
    pane.editor.flush();
    synchronize(state.notes, pane.note);
  }
  leaveActive();
  if (await saveNow()) await api.finishClose();
  else {
    closing = false;
  }
});
api.onCloseComplete(() => { closing = false; });

try {
  translateMarkup();
  let stored = await api.load();
  if(stored?.recoveryRequired && stored.schemaVersion===undefined) {
    stored=await recoverOnStartup(api,stored.previous);
  }
  const firstRun = !demo && ((!stored && !localStorage.getItem('first-language-chosen')) || localStorage.getItem('first-language-pending'));
  if (firstRun) {
    const languageDialog = $('first-language-dialog');
    languageDialog.addEventListener('cancel', event => event.preventDefault());
    languageDialog.addEventListener('close', () => {
      const language = languageDialog.returnValue;
      if (!['zh-TW','zh-CN','en'].includes(language)) return languageDialog.showModal();
      localStorage.removeItem('first-language-pending');
      localStorage.setItem('first-language-chosen','1');
      localStorage.setItem('ui-language',language);
      sessionStorage.setItem('oligarchy-next-view','welcome');
      api.reload();
    });
    languageDialog.showModal();
  } else {
    bindEvents();
    installState(demo ? sample(initialState(),createNote,localDate) : stored ?? initialState());
    void api.locale(locale);
    $('ui-language').value = locale;
    $('ui-language').onchange = async (event) => {
      if (demo) return;
      leaveActive();
      if (!await saveNow()) { event.target.value = locale; return; }
      localStorage.setItem('ui-language',event.target.value);
      api.reload();
    };
    mountSectionZoom();
    onboarding.mount();
    if (api.mobile && !document.querySelector('link[href$="pico.css"]')) (await import('./phone.js')).mountPhone();
    else (await import('./navigation.js')).mountWorkspaceBars();
    const show = key=>{
      if (!$('ledger-panel').hidden) $('close-ledger').click();
      tasks.close();
      if(key==='tasks') tasks.open();
      if(key==='ledger') ledger.open();
    };
    let selectOptions;
    mountWorkspace({
      api,state:()=>state,show,editor,data:dataMenu,
      chooseSettings:select=>{selectOptions=select;},
      select:key=>selectOptions(key),
      showNote(note,block) { show('notes'); if(block) jumpTo(note,block);else switchNote(note); },
      showFolder(folder) {
        show('notes');document.body.classList.remove('focus-mode');$('leave-focus').hidden=true;
        setSidebar(true);librarySearch.value='';openLibraryFolders.add(folder.id);renderLibrary();
        const row=[...$('note-list').querySelectorAll('details')].find(n=>n.dataset.folder===folder.id);
        row?.querySelector('summary')?.focus();
      },
      showTask(task) { show('notes'); tasks.inspect(task); },
      showEntry(item) { show('notes'); ledger.inspect(item); }
    });
    installTools({api,editor,active:selectedBlock,links:backlinks,go:jumpTo});
    mountLayouts(()=>state.settings.layout,layout=>{
      state.settings.layout=layout;
      applyLayout(layout);
      scheduleSave();
    });
  }
} catch (error) {
  state = null;
  status(tr('無法打開本地資料。請保留原資料文件。') + (error.message ? ' ' + tr(error.message) : ''), true);
  document.querySelectorAll('button, input, select').forEach((element) => { element.disabled = true; });
}

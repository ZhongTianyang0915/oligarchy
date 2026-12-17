const editableTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'BR', 'DIV', 'P']);
const fontSizes = { 1: '10px', 2: '13px', 3: '16px', 4: '18px', 5: '24px', 6: '32px', 7: '40px' };
const textCache = new WeakMap();

export function createBlock(kind = 'item', fields = {}) {
  return { id: crypto.randomUUID(), kind, depth: 0, html: '', writtenAt: null, ...fields };
}

export function blockText(block) {
  if (block.kind === 'date') return block.date || '';
  const cached = textCache.get(block);
  if (cached && cached.html === block.html) return cached.text;
  const template = document.createElement('template');
  template.innerHTML = (block.html || '').replace(/<br\s*\/?\s*>|<\/(?:div|p)>/gi, '\n');
  const text = template.content.textContent || '';
  textCache.set(block, { html: block.html, text });
  return text;
}

function safeHTML(html) {
  const template = document.createElement('template');
  template.innerHTML = html || '';
  for (const node of template.content.querySelectorAll('*')) {
    if (!editableTags.has(node.tagName)) {
      node.replaceWith(document.createTextNode(node.textContent));
      continue;
    }
    const style = node.style;
    const reference = node.tagName === 'SPAN' ? node.getAttribute('data-reference') : null;
    const attachment = node.tagName === 'SPAN' ? node.getAttribute('data-asset') : null;
    const assetName = attachment ? node.getAttribute('data-name') : null;
    const props = ['color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration'];
    const values = props.map(property => style[property]);
    if (node.tagName === 'FONT') {
      values[0] ||= node.color;
      values[1] ||= node.face;
      values[2] ||= fontSizes[node.size];
    }
    const element = node.tagName === 'FONT' ? document.createElement('span') : node;
    if (element !== node) {
      element.append(...node.childNodes);
      node.replaceWith(element);
    }
    for (const attribute of [...element.attributes]) element.removeAttribute(attribute.name);
    if (reference && /^[\w-]+$/.test(reference)) {
      element.dataset.reference = reference;
      element.contentEditable = 'false';
    }
    if (attachment && /^[a-f0-9]{64}$/.test(attachment)) {
      element.dataset.asset = attachment;
      element.dataset.name = assetName || '附件';
      element.contentEditable = 'false';
      element.textContent = element.dataset.name;
    }
    props.forEach((property, index) => {
      if (values[index]) element.style[property] = values[index];
    });
  }
  return template.innerHTML;
}

function atBoundary(element, end = false) {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || !element.contains(selection.anchorNode)) return false;
  const range = document.createRange();
  range.selectNodeContents(element);
  if (end) range.setStart(selection.anchorNode, selection.anchorOffset);
  else range.setEnd(selection.anchorNode, selection.anchorOffset);
  return !range.toString();
}

function edgeLine(element, last) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const lines = [...range.getClientRects()].filter(rect => rect.height > 0);
  return last ? lines.at(-1) : lines[0];
}

function atVerticalBoundary(element, direction, caret) {
  const edge = edgeLine(element, direction > 0);
  if (!edge) return atBoundary(element, direction > 0);
  if (!caret.height) {
    return edgeLine(element, direction < 0)?.top === edge.top || atBoundary(element, direction > 0);
  }
  const middle = (edge.top + edge.bottom) / 2;
  return direction > 0 ? caret.bottom > middle : caret.top < middle;
}

function placeCursor(element, atEnd = true) {
  element.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(!atEnd);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

const editorContainers = new WeakMap();
const asElement = node => node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
const rowAt = node => asElement(node)?.closest('.editor-row');

function dragCaret(container, x, y) {
  const point = document.caretRangeFromPoint(x, y);
  const hit = document.elementFromPoint(x, y);
  const direct = hit?.closest('.editor-content');
  if (direct?.closest('.editor-row')?.parentElement === container && direct.contains(point?.startContainer)) return point;

  const bounds = container.getBoundingClientRect();
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
  let nearest, distance = Infinity;
  for (const field of container.querySelectorAll('.editor-row:not([hidden]) > .editor-content')) {
    const rect = field.getBoundingClientRect();
    const gap = Math.max(rect.top - y, y - rect.bottom, 0);
    if (gap >= distance) continue;
    nearest = { field, rect };
    distance = gap;
    if (!gap) break;
  }
  if (!nearest) return null;
  const { field, rect } = nearest;
  const inside = document.caretRangeFromPoint(
    Math.max(rect.left + 0.5, Math.min(rect.right - 0.5, x)),
    Math.max(rect.top + 0.5, Math.min(rect.bottom - 0.5, y))
  );
  if (field.contains(inside?.startContainer)) return inside;
  const edge = document.createRange();
  edge.selectNodeContents(field);
  edge.collapse(x < rect.left + rect.width / 2);
  return edge;
}

function spanningRange(container) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return null;
  const first = rowAt(range.startContainer);
  const last = rowAt(range.endContainer);
  return first && first === last ? null : range;
}

function selectedRows(container, range) {
  const selected = [];
  for (const row of container.children) {
    if (row.hidden || !range.intersectsNode(row)) continue;
    const field = row.querySelector('.editor-content');
    const content = field ?? row;
    const part = document.createRange();
    part.selectNodeContents(content);
    if (part.comparePoint(range.startContainer, range.startOffset) > 0 ||
        part.comparePoint(range.endContainer, range.endOffset) < 0) continue;
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
    if (part.collapsed && content.hasChildNodes()) continue;
    selected.push({ row, field, part });
  }
  return selected;
}

function coversContent(range, content) {
  const before = document.createRange();
  before.selectNodeContents(content);
  before.setEnd(range.startContainer, range.startOffset);
  const after = document.createRange();
  after.selectNodeContents(content);
  after.setStart(range.endContainer, range.endOffset);
  return [before, after].every(remainder => {
    const fragment = remainder.cloneContents();
    return !fragment.textContent && !fragment.querySelector('br, [data-reference], [data-asset]');
  });
}

function copySpanningSelection(event) {
  const selection = window.getSelection();
  const container = asElement(selection?.anchorNode)?.closest('.editor-shell');
  if (!editorContainers.has(container) || !event.clipboardData) return;
  const range = spanningRange(container);
  if (!range) return;
  const lines = [];
  for (const { row, part } of selectedRows(container, range)) {
    const fragment = part.cloneContents();
    for (const br of fragment.querySelectorAll('br')) br.replaceWith(document.createTextNode('\n'));
    for (const block of fragment.querySelectorAll('div, p')) block.after(document.createTextNode('\n'));
    const number = row.querySelector('.editor-number')?.textContent;
    const indent = '  '.repeat(Number(row.dataset.depth) || 0);
    lines.push((number ? indent + number + ' ' : '') + fragment.textContent);
  }
  if (!lines.length) return;
  event.preventDefault();
  event.clipboardData.setData('text/plain', lines.join('\n'));
  if (event.type === 'cut') editorContainers.get(container)(range);
}

document.addEventListener('copy', copySpanningSelection);
document.addEventListener('cut', copySpanningSelection);
function paintSpanningSelection() {
  if (!globalThis.Highlight || !CSS.highlights) return;
  const selection = window.getSelection();
  const container = asElement(selection?.anchorNode)?.closest('.editor-shell');
  const range = editorContainers.has(container) && spanningRange(container);
  if (!range) {
    CSS.highlights.delete('editor-spanning-selection');
    return;
  }
  const highlight = new Highlight(...selectedRows(container, range).map(({ part }) => part));
  CSS.highlights.set('editor-spanning-selection', highlight);
}
document.addEventListener('selectionchange', paintSpanningSelection);

export function createEditor({ container, root, toolbar, onChange, onTime, onFold, onFocus, onComplete, onBlur, canChangeDepth, removeEmptyGroup }) {
  container ??= root;
  editorContainers.set(container, deleteSpanningSelection);
  let verticalX;
  let draggedText = false;
  container.addEventListener('click', event => {
    if (!draggedText) return;
    draggedText = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  container.addEventListener('mousedown', event => {
    verticalX = undefined;
    draggedText = false;
    const field = event.target.closest('.editor-content');
    if (event.button !== 0 || event.shiftKey || event.sourceCapabilities?.firesTouchEvents ||
        !field || event.target.closest('button, [data-asset]')) return;
    const start = dragCaret(container, event.clientX, event.clientY);
    if (!start) return;
    const anchor = start.startContainer;
    const offset = start.startOffset;
    if (event.detail <= 1) {
      event.preventDefault();
      field.focus({ preventScroll: true });
      window.getSelection().collapse(anchor, offset);
    }
    const drag = new AbortController();
    window.addEventListener('mouseup', () => drag.abort(), { once: true, signal: drag.signal });
    window.addEventListener('blur', () => drag.abort(), { once: true, signal: drag.signal });
    container.addEventListener('dragstart', move => move.preventDefault(), { signal: drag.signal });
    window.addEventListener('mousemove', move => {
      if (!(move.buttons & 1) || !container.contains(anchor)) { drag.abort(); return; }
      if (!draggedText && Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < 3) return;
      const end = dragCaret(container, move.clientX, move.clientY);
      if (!end) return;
      draggedText = true;
      move.preventDefault();
      window.getSelection().setBaseAndExtent(anchor, offset, end.startContainer, end.startOffset);
      paintSpanningSelection();
    }, { capture: true, signal: drag.signal });
  });
  let note;
  let activeId;
  let activeRange;
  let indents = [];
  let folded = new Set();
  let composing = false;
  const contents = new Map();
  const rows = new Map();
  const renderedHTML = new Map();
  const transient = new Map();
  let blankContinuation;

  const undoByNote = new Map();
  let history, replaying = false;
  function caret() {
    const selection = window.getSelection();
    const content = contents.get(activeId);
    if (!content || !selection?.rangeCount || !content.contains(selection.anchorNode)) return { id: activeId, offset: 0 };
    const range = document.createRange(); range.selectNodeContents(content);
    range.setEnd(selection.anchorNode, selection.anchorOffset);
    return { id: activeId, offset: range.toString().length, continuation: atBlankContinuation(content) };
  }
  function recordCaret() { if (history) history.current.caret = caret(); }
  function capture() {
    return { blocks: structuredClone(note.blocks), caret: caret(), transient: [...transient], blankContinuation };
  }
  function emit() {
    if (history && !replaying && JSON.stringify(history.current.blocks) !== JSON.stringify(note.blocks)) {
      history.undo.push(history.current);
      if (history.undo.length > 100) history.undo.shift();
      history.redo.length = 0;
      history.current = capture();
    }
    onChange?.(note);
  }
  function undo(redo = false) {
    if (!history) return;
    const source = redo ? history.redo : history.undo, target = redo ? history.undo : history.redo;
    const previous = source.pop(); if (!previous) return;
    target.push(capture()); replaying = true;
    note.blocks = structuredClone(previous.blocks);
    transient.clear();
    for (const [id, source] of previous.transient) transient.set(id, source);
    blankContinuation = previous.blankContinuation;
    redraw();
    const content = contents.get(previous.caret?.id);
    if (content) {
      focusBlock(previous.caret.id, false);
      if (previous.caret.continuation) selectOffset(content, content.childNodes.length - 1);
      let left = previous.caret.offset;
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      let node;
      while (!previous.caret.continuation && (node = walker.nextNode())) {
        if (left <= node.length) { const range = document.createRange(); range.setStart(node, left); range.collapse(true); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); break; }
        left -= node.length;
      }
    }
    history.current = capture(); onChange?.(note); replaying = false;
  }

  function syncBlock(block) {
    const content = contents.get(block.id);
    if (content) {
      block.html = safeHTML(content.innerHTML);
      renderedHTML.set(block.id, block.html);
    }
  }

  function deleteSpanningSelection(range) {
    const selected = new Map(selectedRows(container, range).filter(({ field }) => field)
      .map(entry => [entry.row.dataset.blockId, entry]));
    if (!selected.size) return;
    recordCaret();
    blankContinuation = undefined;
    const start = note.blocks.findIndex(block => selected.has(block.id));
    let firstRemaining;
    for (let index = note.blocks.length - 1; index >= start; index--) {
      const block = note.blocks[index];
      const entry = selected.get(block.id);
      if (!entry) continue;
      const { row, field, part } = entry;
      if (coversContent(part, field)) {
        const next = note.blocks[index + 1];
        const keepsChildren = block.kind === 'item' && next?.kind === 'item' && next.depth > block.depth;
        if (!block.groupId && !keepsChildren) {
          note.blocks.splice(index, 1);
          transient.delete(block.id);
          contents.delete(block.id);
          rows.delete(block.id);
          renderedHTML.delete(block.id);
          row.remove();
          continue;
        }
        field.replaceChildren();
        part.selectNodeContents(field);
      } else part.deleteContents();
      part.collapse(true);
      syncBlock(block);
      firstRemaining = { field, part };
    }
    if (!contents.size) {
      const replacement = createBlock();
      note.blocks.push(replacement);
      container.append(createRow(replacement));
    }
    numberAndVisibility();
    if (firstRemaining) {
      const { field, part } = firstRemaining;
      field.focus();
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(part);
      rememberRange(field);
    } else if (!focusAdjacent(start - 1, 1)) {
      focusAdjacent(start, -1);
    }
    emit();
  }

  function numberAndVisibility() {
    const numbers = [];
    let hiddenBelow = Infinity;
    for (const [index, block] of note.blocks.entries()) {
      const row = rows.get(block.id);
      if (!row) continue;
      if (block.kind !== 'item') {
        numbers.length = Math.min(numbers.length, 1);
        hiddenBelow = Infinity;
        row.hidden = false;
        continue;
      }
      const depth = block.depth;
      row.dataset.depth = depth;
      row.style.setProperty('--editor-indent', indentWidth(depth) + 'ch');
      numbers.length = depth + 1;
      const number = (numbers[depth] || 0) + 1;
      const next = note.blocks[index + 1];
      const unusedContinuation = next?.kind === 'date' && !block.writtenAt && !blockText(block).trim();
      if (!unusedContinuation) numbers[depth] = number;
      row.querySelector('.editor-number').textContent = number + '.';
      if (depth <= hiddenBelow) hiddenBelow = Infinity;
      row.hidden = depth > hiddenBelow;
      const canFold = note.blocks[index + 1]?.kind === 'item' && note.blocks[index + 1].depth > depth;
      const button = row.querySelector('.editor-fold');
      button.style.visibility = canFold ? 'visible' : 'hidden';
      button.textContent = folded.has(block.id) ? '\u25B8' : '\u25BE';
      button.setAttribute('aria-expanded', String(!folded.has(block.id)));
      if (canFold && folded.has(block.id) && !row.hidden) hiddenBelow = depth;
    }
  }

  function indentWidth(depth) {
    let width = 0;
    for (let index = 0; index < depth; index += 1) {
      const step = indents[index] ?? indents.at(-1) ?? 4;
      width += step === 'tab' ? 4 : Math.max(0, Number(step) || 0);
    }
    return width;
  }

  function rememberRange(content) {
    const selection = window.getSelection();
    if (selection?.rangeCount && content.contains(selection.anchorNode) && content.contains(selection.focusNode)) {
      activeRange = selection.getRangeAt(0).cloneRange();
    }
  }

  function writeTime(block) {
    if (block.kind !== 'item' || block.writtenAt || !blockText(block).trim()) return false;
    block.writtenAt = new Date().toISOString();
    return true;
  }

  function createRow(block) {
    const row = document.createElement('div');
    row.className = 'editor-row editor-' + block.kind;
    row.dataset.blockId = block.id;
    rows.set(block.id, row);
    if (block.kind === 'date') {
      row.textContent = block.date || '';
      return row;
    }

    if (block.kind === 'item') {
      const fold = document.createElement('button');
      fold.className = 'editor-fold';
      fold.type = 'button';
      fold.title = tr('折疊或展開子條目');
      fold.addEventListener('click', () => toggleFold(block.id));
      const number = document.createElement('span');
      number.className = 'editor-number';
      row.append(fold, number);
      row.addEventListener('contextmenu', event => {
        if (!onTime) return;
        event.preventDefault();
        onTime(block, event);
      });
    }

    const content = document.createElement('div');
    content.className = 'editor-content';
    content.contentEditable = 'true';
    content.setAttribute('role', 'textbox');
    content.setAttribute('aria-multiline', 'true');
    content.spellcheck = false;
    if (block.level || block.kind === 'heading') content.dataset.level = block.level || 1;
    content.innerHTML = safeHTML(block.html);
    renderedHTML.set(block.id, block.html);
    contents.set(block.id, content);
    row.append(content);
    content.addEventListener('focus', () => {
      activeId = block.id;
      activeRange = null;
      onFocus?.(block);
    });
    content.addEventListener('beforeinput', event => {
      const spanning = spanningRange(container);
      if (spanning && !['historyUndo', 'historyRedo'].includes(event.inputType)) {
        event.preventDefault();
        if (event.cancelable && !composing && !event.isComposing &&
            ['deleteContentBackward', 'deleteContentForward'].includes(event.inputType)) deleteSpanningSelection(spanning);
        return;
      }
      if (['historyUndo', 'historyRedo'].includes(event.inputType)) { event.preventDefault(); undo(event.inputType === 'historyRedo'); }
      else recordCaret();
      if (event.inputType === 'deleteContentBackward' && event.cancelable && !event.isComposing && !composing &&
          handleBackspace(block, content)) event.preventDefault();
    });
    content.addEventListener('compositionstart', () => { recordCaret(); composing = true; });
    content.addEventListener('compositionend', () => {
      composing = false;
      syncBlock(block);
      if (note.blocks[note.blocks.indexOf(block) + 1]?.kind === 'date') numberAndVisibility();
      emit();
    });
    content.addEventListener('input', event => {
      verticalX = undefined;
      if (composing || event.isComposing) return;
      syncBlock(block);
      if (note.blocks[note.blocks.indexOf(block) + 1]?.kind === 'date') numberAndVisibility();
      rememberRange(content);
      emit();
    });
    for (const event of ['mouseup', 'keyup', 'blur']) content.addEventListener(event, () => rememberRange(content));
    content.addEventListener('blur', () => {
      const documentAtBlur = note;
      queueMicrotask(() => onBlur?.(documentAtBlur, block));
    });
    content.addEventListener('keydown', event => handleKey(event, block, content));
    if (window.notesAPI?.mobile) content.addEventListener('beforeinput', event => {
      if (event.defaultPrevented || event.inputType !== 'insertParagraph' || event.isComposing || composing || !event.cancelable) return;
      event.preventDefault();
      splitBlock(note.blocks.indexOf(block), block, content);
    });
    content.addEventListener('paste', event => {
      event.preventDefault();
      document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    });
    return row;
  }

  function redraw() {
    contents.clear();
    rows.clear();
    renderedHTML.clear();
    activeRange = null;
    container.replaceChildren(...note.blocks.map(createRow));
    numberAndVisibility();
  }

  function toggleFold(id) {
    if (folded.has(id)) folded.delete(id);
    else folded.add(id);
    numberAndVisibility();
    onFold?.(id, folded.has(id));
  }

  function focusBlock(id, end = true) {
    if (!note) return false;
    const index = note.blocks.findIndex(block => block.id === id);
    if (index < 0) return false;
    const block = note.blocks[index];
    if (block.kind === 'item') {
      let depth = block.depth;
      for (let i = index - 1; i >= 0 && depth > 0; i -= 1) {
        const ancestor = note.blocks[i];
        if (ancestor.kind !== 'item') break;
        if (ancestor.depth >= depth) continue;
        depth = ancestor.depth;
        if (folded.has(ancestor.id)) toggleFold(ancestor.id);
      }
    }
    const content = contents.get(id);
    const row = rows.get(id);
    row?.scrollIntoView({ block: 'nearest' });
    if (content) placeCursor(content, end);
    return true;
  }

  function handleKey(event, block, content) {
    if (event.isComposing || composing || event.keyCode === 229) return;
    const plainKey = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
    const vertical = plainKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown');
    const horizontal = plainKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight');
    const paging = plainKey && (event.key === 'PageUp' || event.key === 'PageDown');
    if (!vertical && !paging) verticalX = undefined;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      const range = document.createRange();
      range.selectNodeContents(container);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) { event.preventDefault(); undo(event.shiftKey || event.key.toLowerCase() === 'y'); return; }
    const spanning = spanningRange(container);
    if (spanning) {
      if (plainKey && ['Backspace', 'Delete'].includes(event.key)) {
        event.preventDefault();
        deleteSpanningSelection(spanning);
      } else if (['Enter', 'Backspace', 'Delete'].includes(event.key)) event.preventDefault();
      return;
    }
    recordCaret();
    const index = note.blocks.indexOf(block);
    if (paging && movePage(content, event.key === 'PageDown' ? 1 : -1)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && block.kind === 'item') {
      event.preventDefault();
      if (event.repeat) return;
      let rootIndex = index;
      while (note.blocks[rootIndex].depth > 0 && note.blocks[rootIndex - 1]?.kind === 'item') rootIndex--;
      insertItemAfterBranch(rootIndex, 0, createBlock());
      writeTime(block);
      emit();
      onComplete?.(block);
      return;
    }
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (event.shiftKey) {
        document.execCommand('insertLineBreak');
        syncBlock(block);
        emit();
        return;
      }
      splitBlock(index, block, content);
    }
    if (event.key === 'Backspace' && plainKey && handleBackspace(block, content)) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Tab' && block.kind === 'item') {
      event.preventDefault();
      changeDepth(index, event.shiftKey ? -1 : 1);
    }
    const selection = window.getSelection();
    if (vertical && selection?.rangeCount && selection.isCollapsed && content.contains(selection.anchorNode)) {
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const caret = selection.getRangeAt(0).getBoundingClientRect();
      if (caret.height) verticalX ??= caret.left;
      if (atVerticalBoundary(content, direction, caret)) {
        event.preventDefault();
        if (!focusAdjacent(index, direction, verticalX) && direction > 0 && !event.repeat &&
            !atBlankContinuation(content) &&
            (blockText(block).replace(/\u200B/g, '').trim() || content.querySelector('[data-asset], [data-reference]'))) {
          appendBlankContinuation(block, content);
          emit();
        }
      }
    }
    if (horizontal && selection?.rangeCount && selection.isCollapsed && content.contains(selection.anchorNode)) {
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const caret = selection.getRangeAt(0).getBoundingClientRect();
      if (atBoundary(content, direction > 0) && atVerticalBoundary(content, direction, caret) &&
          focusAdjacent(index, direction)) event.preventDefault();
    }
  }

  function selectOffset(content, offset) {
    window.getSelection().collapse(content, offset);
    rememberRange(content);
  }

  function atBlankContinuation(content) {
    const selection = window.getSelection();
    return Boolean(blankContinuation) && blankContinuation.id === activeId && content.innerHTML === blankContinuation.after &&
      selection?.isCollapsed && selection.anchorNode === content &&
      selection.anchorOffset === content.childNodes.length - 1;
  }

  function appendBlankContinuation(block, content) {
    const before = content.innerHTML;
    content.append(document.createElement('br'), document.createElement('br'));
    blankContinuation = { id: block.id, before, after: content.innerHTML };
    syncBlock(block);
    selectOffset(content, content.childNodes.length - 1);
    content.closest('.editor-row').scrollIntoView({ block: 'nearest' });
  }

  function handleBackspace(block, content) {
    if (atBlankContinuation(content)) {
      content.innerHTML = blankContinuation.before;
      blankContinuation = undefined;
      syncBlock(block);
      if (block.depth > 0) {
        let parentIndex = note.blocks.indexOf(block) - 1;
        while (note.blocks[parentIndex]?.kind === 'item' && note.blocks[parentIndex].depth >= block.depth) parentIndex--;
        const parent = note.blocks[parentIndex];
        if (parent?.kind === 'item') {
          const next = createBlock('item', { depth: parent.depth });
          transient.set(next.id, { sourceId: parent.id, promoted: true });
          insertItemAfterBranch(parentIndex, parent.depth, next);
          emit();
          return true;
        }
      }
      focusBlock(block.id);
      emit();
      return true;
    }
    if (joinPreviousItem(block, content)) return true;
    if (block.kind !== 'item' || !atBoundary(content) || blockText(block).replace(/\u200B/g, '').trim() ||
        content.querySelector('[data-asset], [data-reference]')) return false;
    const index = note.blocks.indexOf(block);
    const { sourceId, promoted } = transient.get(block.id) ?? {};
    const previous = (sourceId && note.blocks.find(candidate => candidate.id === sourceId)) || note.blocks[index - 1];
    const following = note.blocks[index + 1];
    if (previous?.kind !== 'item' && following?.kind !== 'item') return false;
    const hasChildren = following?.kind === 'item' && following.depth > block.depth;
    if (block.groupId && (hasChildren || !removeEmptyGroup?.(note, block))) return true;
    const previousContent = contents.get(previous?.id);
    const continuation = !hasChildren && sourceId && sourceId === previous?.id && !(promoted && block.depth === 0);
    for (let child = index + 1; note.blocks[child]?.kind === 'item' && note.blocks[child].depth > block.depth; child++) {
      note.blocks[child].depth--;
    }
    note.blocks.splice(index, 1);
    transient.delete(block.id);
    contents.delete(block.id);
    rows.delete(block.id);
    renderedHTML.delete(block.id);
    content.closest('.editor-row').remove();
    numberAndVisibility();
    if (hasChildren || previous?.kind !== 'item') focusBlock(following.id, false);
    else focusBlock(previous.id);
    if (continuation && previousContent) appendBlankContinuation(previous, previousContent);
    emit();
    return true;
  }

  function joinPreviousItem(block, content) {
    if (block.kind !== 'item' || block.groupId || !atBoundary(content)) return false;
    if (!blockText(block).replace(/\u200B/g, '').trim() && !content.querySelector('[data-asset], [data-reference]')) return false;
    const index = note.blocks.indexOf(block);
    let previousIndex = index - 1;
    while (note.blocks[previousIndex]?.kind === 'item' && note.blocks[previousIndex].depth > block.depth) previousIndex--;
    const previous = note.blocks[previousIndex];
    if (previous?.kind !== 'item' || previous.depth !== block.depth || previous.groupId) return false;
    const previousContent = contents.get(previous.id);
    if (!previousContent) return false;

    const lineBreak = document.createElement('br');
    previousContent.append(lineBreak, ...content.childNodes);
    syncBlock(previous);
    note.blocks.splice(index, 1);
    transient.delete(block.id);
    contents.delete(block.id);
    rows.delete(block.id);
    renderedHTML.delete(block.id);
    content.closest('.editor-row').remove();
    numberAndVisibility();
    focusBlock(previous.id);
    const cursor = document.createRange();
    cursor.setStartAfter(lineBreak);
    cursor.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(cursor);
    rememberRange(previousContent);
    emit();
    return true;
  }

  function focusAdjacent(index, direction, x) {
    for (let next = index + direction; next >= 0 && next < note.blocks.length; next += direction) {
      const content = contents.get(note.blocks[next].id);
      if (!content || content.closest('.editor-row').hidden) continue;
      focusBlock(note.blocks[next].id, direction < 0);
      const line = edgeLine(content, direction < 0);
      if (line && x !== undefined) {
        const bounds = content.getBoundingClientRect();
        const targetX = Math.max(bounds.left + 0.5, Math.min(bounds.right - 0.5, x));
        const target = document.caretRangeFromPoint(targetX, (line.top + line.bottom) / 2);
        if (target && content.contains(target.startContainer)) {
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(target);
          rememberRange(content);
        }
      }
      return true;
    }
    return false;
  }

  function movePage(content, direction) {
    const pane = container.closest('.scroll-pane');
    const selection = window.getSelection();
    if (!pane || !selection?.rangeCount || !content.contains(selection.focusNode)) return false;
    const cursor = document.createRange();
    cursor.setStart(selection.focusNode, selection.focusOffset);
    cursor.collapse(true);
    const caret = cursor.getBoundingClientRect();
    const bounds = pane.getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(content).lineHeight) || 20;
    const distance = direction * Math.max(lineHeight, pane.clientHeight - lineHeight);
    const scrollTop = pane.scrollTop;
    const currentY = caret.height ? (caret.top + caret.bottom) / 2 : content.getBoundingClientRect().top;
    if (caret.height) verticalX ??= caret.left;
    pane.scrollTop += distance;
    const y = Math.max(bounds.top + 1, Math.min(bounds.bottom - 1, currentY + distance - (pane.scrollTop - scrollTop)));
    const visible = note.blocks.map(block => contents.get(block.id)).filter(field => field && !field.closest('.editor-row').hidden).map(field => ({
      field, rect: field.getBoundingClientRect(),
    })).filter(({ rect }) => rect.bottom > bounds.top && rect.top < bounds.bottom);
    const target = direction > 0
      ? visible.find(({ rect }) => rect.bottom > y) ?? visible.at(-1)
      : visible.findLast(({ rect }) => rect.top < y) ?? visible[0];
    if (!target) return true;
    const { field, rect } = target;
    const x = Math.max(rect.left + 0.5, Math.min(rect.right - 0.5, verticalX ?? rect.left));
    const targetY = Math.max(rect.top + 1, Math.min(rect.bottom - 1, y));
    const point = document.caretRangeFromPoint(x, targetY);
    if (point && field.contains(point.startContainer)) {
      field.focus({ preventScroll: true });
      selection.removeAllRanges();
      selection.addRange(point);
      rememberRange(field);
    } else placeCursor(field, direction > 0);
    return true;
  }

  function splitBlock(index, block, content) {
    const selection = window.getSelection();
    let remainder = '';
    if (selection?.rangeCount && content.contains(selection.getRangeAt(0).commonAncestorContainer)) {
      const range = selection.getRangeAt(0);
      if (!range.collapsed) range.deleteContents();
      range.setEnd(content, content.childNodes.length);
      const tail = document.createElement('div');
      tail.append(range.extractContents());
      remainder = safeHTML(tail.innerHTML);
    }
    syncBlock(block);
    writeTime(block);
    const item = block.kind === 'item';
    const next = createBlock(item ? 'item' : 'paragraph', { depth: item ? block.depth : 0, html: remainder });
    if (item && !blockText(next).trim()) transient.set(next.id, { sourceId: block.id });
    insertItemAfterBranch(index, item ? block.depth : null, next);
    emit();
    if (item) onComplete?.(block);
  }

  function insertItemAfterBranch(index, depth, next) {
    let insertion = index + 1;
    while (depth !== null && note.blocks[insertion]?.kind === 'item' && note.blocks[insertion].depth > depth) {
      insertion += 1;
    }
    const after = note.blocks[insertion];
    note.blocks.splice(insertion, 0, next);
    const afterRow = after && rows.get(after.id);
    container.insertBefore(createRow(next), afterRow || null);
    numberAndVisibility();
    focusBlock(next.id, false);
  }

  function changeDepth(index, direction) {
    const block = note.blocks[index];
    const previous = note.blocks[index - 1];
    const oldDepth = block.depth;
    const depth = oldDepth + direction;
    if (depth < 0 || (direction > 0 && (previous?.kind !== 'item' || previous.depth < oldDepth))) return;
    if (canChangeDepth && !canChangeDepth(note, block, previous, depth)) return;
    let end = index + 1;
    while (note.blocks[end]?.kind === 'item' && note.blocks[end].depth > oldDepth) end += 1;
    if (direction < 0) {
      let destination = end;
      while (note.blocks[destination]?.kind === 'item' && note.blocks[destination].depth >= oldDepth) {
        destination += 1;
      }
      if (destination > end) {
        const boundary = note.blocks[destination];
        const moved = note.blocks.splice(index, end - index);
        note.blocks.splice(destination - moved.length, 0, ...moved);
        const afterRow = boundary ? rows.get(boundary.id) : null;
        const selection = window.getSelection();
        const anchor = selection?.anchorNode;
        const focus = selection?.focusNode;
        const anchorOffset = selection?.anchorOffset;
        const focusOffset = selection?.focusOffset;
        for (const entry of moved) container.insertBefore(rows.get(entry.id), afterRow);
        for (const entry of moved) entry.depth += direction;
        numberAndVisibility();
        const content = contents.get(block.id);
        content.focus({ preventScroll: true });
        if (content.contains(anchor) && content.contains(focus)) {
          selection.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
        }
        emit();
        return;
      }
    }
    for (let next = index; next < end; next += 1) note.blocks[next].depth += direction;
    numberAndVisibility();
    emit();
  }

  function setDocument(next, options = {}) {
    note = next;
    verticalX = undefined;
    blankContinuation = undefined;
    indents = options.indents ?? indents;
    folded = new Set(options.folded || []);
    activeId = null;
    transient.clear();
    composing = false;
    redraw();
    history = undoByNote.get(note.id);
    if (!history || JSON.stringify(history.current.blocks) !== JSON.stringify(note.blocks)) {
      history = { undo: [], redo: [], current: capture() }; undoByNote.set(note.id, history);
    }
  }

  function refreshFromModel(next) {
    if (note !== next || container.children.length !== next.blocks.length) return false;
    for (const [index, block] of next.blocks.entries()) {
      const row = container.children[index];
      const content = contents.get(block.id);
      if (row.dataset.blockId !== block.id || !row.classList.contains('editor-' + block.kind) ||
          (block.kind === 'item' && Number(row.dataset.depth) !== block.depth) ||
          (block.kind === 'date' && row.textContent !== block.date) ||
          (content && Number(content.dataset.level || 0) !== (block.level || (block.kind === 'heading' ? 1 : 0)))) return false;
    }
    for (const block of next.blocks) {
      const content = contents.get(block.id);
      if (!content || renderedHTML.get(block.id) === block.html) continue;
      content.innerHTML = safeHTML(block.html);
      renderedHTML.set(block.id, block.html);
    }
    return true;
  }

  function flush() {
    if (!note) return [];
    const active = note.blocks.find(block => block.id === activeId);
    if (active) {
      syncBlock(active);
      writeTime(active);
    }
    const last = note.blocks.findLast(block => block.kind === 'item' && blockText(block).trim());
    if (last) writeTime(last);
    return note.blocks;
  }

  function format(command, value) {
    if (!note) return;
    const block = note.blocks.find(block => block.id === activeId);
    const content = contents.get(activeId);
    if (!block || !content) return;
    const range = activeRange;
    content.focus({ preventScroll: true });
    if (range && content.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (command === 'heading') {
      if (block.kind !== 'item') block.kind = value ? 'heading' : 'paragraph';
      block.level = value || undefined;
      const row = content.closest('.editor-row');
      row.className = 'editor-row editor-' + block.kind;
      if (value) content.dataset.level = value;
      else delete content.dataset.level;
    } else if (command !== 'heading') {
      document.execCommand('styleWithCSS', false, true);
      document.execCommand(command, false, value);
      syncBlock(block);
      rememberRange(content);
    }
    emit();
  }

  function addFormatBrush() {
    const brush = document.createElement('button');
    brush.type = 'button';
    brush.textContent = tr('格式刷');
    brush.setAttribute('aria-pressed', 'false');
    let copied;
    const cancel = () => {
      copied = null;
      brush.setAttribute('aria-pressed', 'false');
    };
    brush.onmousedown = (event) => event.preventDefault();
    brush.onclick = () => {
      if (copied) { cancel(); return; }
      const field = contents.get(activeId);
      const node = activeRange?.startContainer;
      if (!field || !node || !field.contains(node)) return;
      const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      const css = getComputedStyle(element);
      const decorations = [];
      for (let ancestor = element; field.contains(ancestor); ancestor = ancestor.parentElement) {
        decorations.push(getComputedStyle(ancestor).textDecorationLine);
      }
      copied = { fontFamily: css.fontFamily, fontSize: css.fontSize, color: css.color,
        fontWeight: css.fontWeight, fontStyle: css.fontStyle,
        textDecoration: ['underline', 'line-through'].filter((value) => decorations.some((line) => line.includes(value))).join(' ') || 'none' };
      brush.setAttribute('aria-pressed', 'true');
    };
    function apply() {
      const selection = window.getSelection();
      if (!copied || !selection.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const content = contents.get(activeId);
      if (!content?.contains(range.commonAncestorContainer)) return;
      const wrapper = document.createElement('span');
      Object.assign(wrapper.style, copied);
      wrapper.append(range.cloneContents());
      for (const element of wrapper.querySelectorAll('*')) {
        if (element.closest('[data-reference], [data-asset]')) continue;
        if (/^(B|STRONG|I|EM|U|S|STRIKE|FONT)$/.test(element.tagName)) element.replaceWith(...element.childNodes);
        else element.removeAttribute('style');
      }
      cancel();
      document.execCommand('removeFormat');
      document.execCommand('insertHTML', false, wrapper.outerHTML);
      syncBlock(note.blocks.find((block) => block.id === activeId));
      emit();
    }
    container.addEventListener('mouseup', apply);
    container.addEventListener('keyup', (event) => {
      if (event.key === 'Escape') cancel();
      else if (event.shiftKey) apply();
    });
    toolbar.append(brush);
  }

  if (toolbar) {
    const controls = [
      ['加粗', 'B', 'bold'], ['斜體', 'I', 'italic'], ['下劃線', 'U', 'underline'],
      ['刪除線', 'S', 'strikeThrough'],
    ];
    for (const [title, label, command] of controls) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = tr(title);
      button.setAttribute('aria-label', tr(title));
      button.textContent = label;
      button.dataset.format = command;
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => format(command));
      toolbar.append(button);
    }
    function addSelect(label, command, choices, cast = value => value) {
      const select = document.createElement('select');
      select.dataset.format = command;
      select.setAttribute('aria-label', tr(label));
      select.add(new Option(tr(label), ''));
      for (const [name, value] of choices) select.add(new Option(tr(name), value));
      select.addEventListener('change', () => {
        if (select.value) format(command, cast(select.value));
        select.selectedIndex = 0;
      });
      toolbar.append(select);
    }
    addSelect('字號', 'fontSize', Object.entries(fontSizes).map(([number, size]) => [size, number]));
    addSelect('段落', 'heading', [['正文', 0], ...[1, 2, 3, 4, 5, 6].map(level => [tr('標題 {n}', {n:level}), level])], Number);
    addFormatBrush();
  }

  return {
    refreshFromModel,
    setDocument,
    render: setDocument,
    flush,
    finish: flush,
    focusBlock,
    focus: focusBlock,
    toggleFold,
    getActiveId: () => activeId,
    changeActiveDepth(direction) {
      const index = note?.blocks.findIndex(block => block.id === activeId) ?? -1;
      if (index >= 0 && note.blocks[index].kind === 'item') changeDepth(index, direction);
    },
    setIndents(values) { indents = values; if (note) numberAndVisibility(); },
    format,
  };
}
import { tr } from './i18n.js';


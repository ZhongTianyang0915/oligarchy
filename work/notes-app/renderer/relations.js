import { blockText, createBlock } from './editor.js';

export function subtree(note, root) {
  const index = note.blocks.indexOf(root);
  if (index < 0) return [];
  let end = index + 1;
  while (note.blocks[end]?.kind === 'item' && note.blocks[end].depth > root.depth) end++;
  return note.blocks.slice(index, end);
}

export function locations(notes) {
  const result = [];
  for (const note of notes) {
    const counters = [];
    let date = '';
    for (const [index, block] of note.blocks.entries()) {
      if (block.kind !== 'item') {
        counters.length = Math.min(counters.length, 1);
        if (block.kind === 'date') date = block.date;
        continue;
      }
      counters.length = block.depth + 1;
      const number = (counters[block.depth] || 0) + 1;
      if (note.blocks[index + 1]?.kind === 'date' && !block.writtenAt && !blockText(block).trim()) continue;
      counters[block.depth] = number;
      const path = counters.join('.');
      const prefix = note.type === 'journal' && date ? date.slice(2).replaceAll('-', '.') : note.alias || note.title;
      result.push({ note, block, path, label: prefix ? prefix + '.' + path : path });
    }
  }
  return result;
}

export function routeFor(notes, block) {
  const match = blockText(block).match(/^([^\s.]+)(?:\.([1-9]\d*(?:\.[1-9]\d*)*))?[ \u00a0\u3000]/);
  if (!match) return null;
  const [, alias, path] = match;
  const note = notes.find((item) => item.type === 'note' && !item.deletedAt && item.alias === alias);
  if (!note) return null;
  const parent = path ? locations([note]).find((item) => item.path === path)?.block : null;
  return { note, parent, path, marker: match[0].trim() };
}

export function linkedRoot(note, block) {
  let depth = block.depth + 1;
  for (let index = note.blocks.indexOf(block); index >= 0; index--) {
    const current = note.blocks[index];
    if (current.kind !== 'item') break;
    if (current.depth >= depth) continue;
    if (current.groupId) return current;
    depth = current.depth;
  }
  return null;
}

function copyContent(target, source) {
  target.html = source.html;
  target.writtenAt = source.writtenAt;
  target.level = source.level;
}

export function synchronize(notes, note, history) {
  for (const root of note.blocks.filter((block) => block.groupId)) {
    const peerNote = notes.find((candidate) => candidate !== note && !candidate.deletedAt && candidate.blocks.some((block) => block.groupId === root.groupId));
    if (!peerNote) continue;
    const peer = peerNote.blocks.find((block) => block.groupId === root.groupId);
    const original = subtree(note, root);
    const existing = subtree(peerNote, peer);
    const byKey = new Map(existing.map((block) => [block.sharedKey, block]));
    const previousIds = new Map();
    for (const entry of history?.[peerNote.id] ?? []) {
      for (const block of JSON.parse(entry.data).blocks) if (block.sharedKey) previousIds.set(block.sharedKey, block.id);
    }
    const next = original.map((block) => {
      block.sharedKey ??= crypto.randomUUID();
      const previousId = previousIds.get(block.sharedKey);
      const copy = byKey.get(block.sharedKey) ?? createBlock('item', previousId && !peerNote.blocks.some((item) => item.id === previousId) ? { id: previousId } : {});
      copy.sharedKey = block.sharedKey;
      copy.depth = peer.depth + block.depth - root.depth;
      copyContent(copy, block);
      return copy;
    });
    peerNote.blocks.splice(peerNote.blocks.indexOf(peer), existing.length, ...next);
  }
}

export function placeGroup(journal, root, route, previous = []) {
  root.groupId ??= crypto.randomUUID();
  root.routeMarker = route.marker;
  delete root.detachedMarker;
  if (!route.parent) {
    while (route.note.blocks.at(-1)?.kind === 'item') {
      const last = route.note.blocks.at(-1);
      if (last.groupId || last.sharedKey || last.writtenAt || blockText(last).trim()) break;
      route.note.blocks.pop();
    }
  }
  const index = route.parent ? route.note.blocks.indexOf(route.parent) + subtree(route.note, route.parent).length : route.note.blocks.length;
  const depth = route.parent ? route.parent.depth + 1 : 0;
  const previousByKey = new Map(previous.map((block) => [block.sharedKey, block]));
  const copies = subtree(journal, root).map((block) => {
    block.sharedKey ??= crypto.randomUUID();
    const copy = previousByKey.get(block.sharedKey) ?? createBlock();
    copy.sharedKey = block.sharedKey;
    copy.depth = depth + block.depth - root.depth;
    copyContent(copy, block);
    return copy;
  });
  copies[0].groupId = root.groupId;
  route.note.blocks.splice(index, 0, ...copies);
}

export function moveGroupForChangedAlias(notes, note, block) {
  const root = linkedRoot(note, block);
  if (!root) return false;
  const related = notes.filter(candidate => !candidate.deletedAt &&
    candidate.blocks.some(item => item.groupId === root.groupId));
  if (related.length !== 2) return false;
  const journal = related.find(candidate => candidate.type === 'journal');
  const previous = related.find(candidate => candidate.type === 'note');
  if (!journal || !previous) return false;
  const journalRoot = journal.blocks.find(item => item.groupId === root.groupId);
  const route = routeFor(notes, journalRoot);
  const previousAlias = journalRoot.routeMarker?.split('.')[0] ?? previous.alias;
  if (!route || route.note === previous || route.note.alias === previousAlias || (route.path && !route.parent) ||
      (route.parent && linkedRoot(route.note, route.parent))) return false;
  const peer = previous.blocks.find(item => item.groupId === root.groupId);
  const existing = subtree(previous, peer);
  previous.blocks.splice(previous.blocks.indexOf(peer), existing.length);
  placeGroup(journal, journalRoot, route, existing);
  return true;
}

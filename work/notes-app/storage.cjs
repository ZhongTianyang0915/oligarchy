const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function validateState(state) {
  if (state === null || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('資料格式無效。');
  }
  if (state.schemaVersion !== 1) {
    if (!Number.isInteger(state.schemaVersion)) throw new Error('資料版本無效。');
    const error = new Error('此應用版本無法讀取該資料格式。');
    error.code = 'UNSUPPORTED_SCHEMA';
    throw error;
  }
  if (!Array.isArray(state.notes) || !state.settings || typeof state.settings !== 'object' || Array.isArray(state.settings)) {
    throw new Error('資料缺少筆記或設置。');
  }
  return state;
}

async function readState(file) {
  let contents;
  try {
    contents = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { missing: true };
    throw error;
  }
  try {
    return { contents, state: validateState(JSON.parse(contents)) };
  } catch (error) {
    if (error.code === 'UNSUPPORTED_SCHEMA') throw error;
    return { invalid: true };
  }
}

async function replaceFile(file, contents) {
  const directory = path.dirname(file);
  await fs.mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(file)}-${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temporary, 'wx');
    try {
      await handle.writeFile(contents, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

function createStore(directory) {
  const currentFile = path.join(directory, 'notes.json');
  const backupFile = path.join(directory, 'notes.previous.json');
  let pending = Promise.resolve();

  function enqueue(action) {
    const result = pending.then(action);
    pending = result.catch(() => {});
    return result;
  }

  async function recover(current) {
    if (current.state) return current;
    const backup = await readState(backupFile);
    if (backup.state) return backup;
    if (current.missing && backup.missing) return { missing: true };
    throw new Error('無法讀取筆記資料或上次儲存的副本。原文件已保留。');
  }

  return {
    load: () => enqueue(async () => (await recover(await readState(currentFile))).state ?? null),
    save: (state) => enqueue(async () => {
      const contents = JSON.stringify(validateState(state));
      const current = await readState(currentFile);
      if (contents === current.contents) return;
      const previous = await recover(current);
      await replaceFile(backupFile, previous.contents ?? contents);
      await replaceFile(currentFile, contents);
    }),
    refreshRecovery: () => enqueue(async () => {
      const current = await readState(currentFile);
      if (!current.state) throw new Error('無法更新恢復副本。');
      await replaceFile(backupFile, current.contents);
    }),
    flush: () => pending,
  };
}

module.exports = { createStore, replaceFile, validateState };

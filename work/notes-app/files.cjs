const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync, gunzipSync, deflateRawSync, crc32 } = require('node:zlib');
const { dialog, shell } = require('electron');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { replaceFile, validateState } = require('./storage.cjs');

function zip(entries) {
  const local = [], central = [];
  let offset = 0, directorySize = 0;
  for (const [name, value] of entries) {
    const filename = Buffer.from(name);
    const source = Buffer.from(value);
    const compressed = deflateRawSync(source);
    const header = Buffer.alloc(30), index = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    index.writeUInt32LE(0x02014b50);
    index.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc32(source), 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(source.length, 22);
    header.writeUInt16LE(filename.length, 26);
    header.copy(index, 6, 4, 30);
    index.writeUInt32LE(offset, 42);
    local.push(header, filename, compressed);
    central.push(index, filename);
    offset += header.length + filename.length + compressed.length;
    directorySize += index.length + filename.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

function cleanName(name) {
  const clean = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[ .]+$/g, '').slice(0, 120) || '文件';
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? '_' + clean : clean;
}

const imageTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

function asset(name, bytes) {
  if (bytes.length > 30 * 1024 * 1024) throw new Error('單個文件最多 30 MB。');
  name = cleanName(name);
  const id = createHash('sha256').update(bytes).digest('hex');
  return { id, name, mime: imageTypes[path.extname(name).slice(1).toLowerCase()] || '', data: bytes.toString('base64') };
}

function assetBytes(entry) {
  if (!entry || !/^[a-f0-9]{64}$/.test(entry.id) || typeof entry.data !== 'string' || entry.data.length > 42 * 1024 * 1024) {
    throw new Error('附件資料無效。');
  }
  const bytes = Buffer.from(entry.data, 'base64');
  if (createHash('sha256').update(bytes).digest('hex') !== entry.id) throw new Error('附件校驗失敗。');
  return bytes;
}

function checkBackup(state) {
  validateState(state);
  const validBlocks = (blocks) => Array.isArray(blocks) && blocks.every((block) => typeof block?.id === 'string' &&
    ['item', 'date', 'heading', 'paragraph'].includes(block.kind) && typeof block.html === 'string' &&
    Number.isInteger(block.depth) && block.depth >= 0 && block.depth <= 1000);
  const ids = new Set();
  if (!state.notes.length || state.notes.some((note) => {
    if (typeof note?.id !== 'string' || ids.has(note.id) || typeof note.title !== 'string' ||
        !['journal', 'note'].includes(note.type) || !validBlocks(note.blocks)) return true;
    ids.add(note.id);
    return false;
  })) throw new Error('備份中的筆記結構無效。');
  const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(value + 'T12:00:00').valueOf());
  if (state.tasks && (!Array.isArray(state.tasks) || state.tasks.some((task) => typeof task?.id !== 'string' ||
    typeof task.title !== 'string' || (task.refs !== undefined && !Array.isArray(task.refs)) || !['once', 'daily', 'period', 'routine'].includes(task.type) ||
    (task.type === 'once' ? task.date && !date(task.date) : !date(task.start) || (task.end && !date(task.end)))))) {
    throw new Error('備份中的待辦記錄無效。');
  }
  for (const [key, entries] of Object.entries(state.history ?? {})) {
    if (!ids.has(key) || !Array.isArray(entries) || entries.some((entry) => {
      try {
        const version = JSON.parse(entry.data);
        return typeof version.title !== 'string' || !validBlocks(version.blocks);
      } catch { return true; }
    })) throw new Error('備份中的歷史版本無效。');
  }
  if (state.bookmarks && (!Array.isArray(state.bookmarks) || state.bookmarks.some((entry) =>
    typeof entry?.id !== 'string' || typeof entry.name !== 'string' || !ids.has(entry.noteId)))) throw new Error('備份中的書籤無效。');
  if (state.settings.indents && (!Array.isArray(state.settings.indents) || state.settings.indents.some((value) =>
    value !== 'tab' && (!Number.isFinite(value) || value < 0 || value > 100)))) throw new Error('備份中的縮進設置無效。');
  for (const [id, entry] of Object.entries(state.assets ?? {})) {
    if (entry?.id !== id || typeof entry.name !== 'string' || (entry.mime && !Object.values(imageTypes).includes(entry.mime))) {
      throw new Error('備份中的附件記錄無效。');
    }
    assetBytes(entry);
  }
}

function fileHandlers(getWindow, directory) {
  const mirrored = new Set();
  return {
    async mirrorAssets(assets) {
      for (const entry of Object.values(assets ?? {})) {
        if (mirrored.has(entry.id)) continue;
        const bytes = assetBytes(entry), file = path.join(directory, 'attachments', entry.id, cleanName(entry.name));
        try { await fs.access(file); } catch { await replaceFile(file, bytes); }
        mirrored.add(entry.id);
      }
    },
    async cleanCache(ids) {
      if (!Array.isArray(ids) || ids.some((id) => !/^[a-f0-9]{64}$/.test(id))) throw new Error('無效的附件標識。');
      const cache = path.resolve(directory, 'opened-attachments');
      for (const id of ids) {
        const folder = path.resolve(cache, id);
        if (path.dirname(folder) !== cache) throw new Error('無效的附件目錄。');
        await fs.rm(folder, { recursive: true, force: true, maxRetries: 2 });
      }
    },
    assetFrom({ name, bytes }) {
      return asset(name, Buffer.from(bytes));
    },
    async fonts() {
      if (process.platform === 'linux') {
        try {
          const { stdout } = await promisify(execFile)('fc-list', ['--format=%{family}\n'],
            { timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
          return [...new Set(stdout.split(/[\n,]/).map(family => family.trim()).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b));
        } catch (error) {
          if (error.code === 'ENOENT') return [];
          throw error;
        }
      }
      if (process.platform !== 'win32') return [];
      const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Drawing; (New-Object Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }";
      const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true, timeout: 10000 });
      return [...new Set(stdout.split(/\r?\n/).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    },
    async pick() {
      const result = await dialog.showOpenDialog(getWindow(), { properties: ['openFile', 'multiSelections'] });
      const results = [];
      for (const file of result.filePaths) {
        if ((await fs.stat(file)).size > 30 * 1024 * 1024) throw new Error('單個文件最多 30 MB。');
        results.push(asset(path.basename(file), await fs.readFile(file)));
      }
      return results;
    },
    async open(entry) {
      const name = cleanName(entry.name);
      if (!/\.(pdf|pptx?|docx?|xlsx?|txt|md|csv|rtf|odt|odp|ods|png|jpe?g|gif|webp|bmp)$/i.test(name)) {
        throw new Error('請先另存該格式的附件，再從文件管理器打開。');
      }
      const file = path.join(directory, 'opened-attachments', entry.id, name);
      await replaceFile(file, assetBytes(entry));
      const error = await shell.openPath(file);
      if (error) throw new Error(error);
    },
    async saveAsset(entry) {
      const result = await dialog.showSaveDialog(getWindow(), { defaultPath: cleanName(entry.name) });
      if (result.filePath) await replaceFile(result.filePath, assetBytes(entry));
      return Boolean(result.filePath);
    },
    async exportLedger(csv) {
      if (typeof csv !== 'string') throw new Error('無效的記帳資料。');
      const result = await dialog.showSaveDialog(getWindow(), {
        defaultPath: '記帳.csv', filters: [{ name: 'CSV', extensions: ['csv'] }]
      });
      if (result.filePath) await replaceFile(result.filePath, '\uFEFF' + csv);
      return Boolean(result.filePath);
    },
    async restoreLocal() {
      const dir=path.join(directory,'backups');
      const names=await fs.readdir(dir).catch(error=>{if(error.code==='ENOENT')return [];throw error});
      return names.filter(name=>/^(?:before-import|\d{4}-\d{2}-\d{2})\.sijibak$/.test(name)).sort().reverse().map(s=>s.slice(0,-8));
    },
    async readLocal(name) {
      if(name==='previous'){
        const copy=JSON.parse(await fs.readFile(path.join(directory,'notes.previous.json'),'utf8'));
        checkBackup(copy);
        return copy;
      }
      if(typeof name!=='string'||!/^(?:before-import|\d{4}-\d{2}-\d{2})$/.test(name))throw new Error('Invalid backup');
      const archive=JSON.parse(gunzipSync(await fs.readFile(path.join(directory,'backups',name+'.sijibak')),{maxOutputLength:512*1024*1024}));
      if(archive.format!=='siji-backup'||archive.version!==1)throw new Error('Invalid backup');
      checkBackup(archive.state);
      return archive.state;
    },
    async markdown({name,content}) {
      if (typeof content !== 'string') throw new Error('Invalid Markdown');
      const result = await dialog.showSaveDialog(getWindow(), {defaultPath:cleanName(name)+'.md',filters:[{name:'Markdown',extensions:['md']}]});
      if (!result.filePath) return false;
      await replaceFile(result.filePath, content);
      return true;
    },
    async exportData(state) {
      validateState(state);
      const contents = JSON.stringify({ format: 'siji-backup', version: 1, state });
      if (Buffer.byteLength(contents) > 512 * 1024 * 1024) throw new Error('備份資料超過 512 MB。');
      const result = await dialog.showSaveDialog(getWindow(), { defaultPath: '筆記備份.sijibak', filters: [{ name: '筆記備份', extensions: ['sijibak'] }] });
      if (result.filePath) await replaceFile(result.filePath, gzipSync(contents));
      return Boolean(result.filePath);
    },
    async importData() {
      const result = await dialog.showOpenDialog(getWindow(), { properties: ['openFile'], filters: [{ name: '筆記備份', extensions: ['sijibak'] }] });
      if (!result.filePaths.length) return null;
      if ((await fs.stat(result.filePaths[0])).size > 512 * 1024 * 1024) throw new Error('備份文件過大。');
      const backup = JSON.parse(gunzipSync(await fs.readFile(result.filePaths[0]), { maxOutputLength: 512 * 1024 * 1024 }));
      if (backup.format !== 'siji-backup' || backup.version !== 1) throw new Error('不支持的備份格式。');
      checkBackup(backup.state);
      return backup.state;
    },
    async docx(payload) {
      const result = await dialog.showSaveDialog(getWindow(), { defaultPath: cleanName(payload.title) + '.docx', filters: [{ name: 'Word 文檔', extensions: ['docx'] }] });
      if (!result.filePath) return false;
      await replaceFile(result.filePath, makeDocx(payload));
      if (payload.attachments.length) {
        const target = result.filePath.replace(/\.docx$/i, '') + ' 附件';
        const names = new Set();
        for (const entry of payload.attachments) {
          const base = cleanName(entry.name);
          let name = base;
          for (let index = 2; names.has(name.toLowerCase()); index++) name = index + '-' + base;
          names.add(name.toLowerCase());
          await fs.mkdir(target, { recursive: true });
          for (let index = 2;; index++) {
            try { await fs.writeFile(path.join(target, name), assetBytes(entry), { flag: 'wx' }); break; }
            catch (error) { if (error.code !== 'EEXIST') throw error; name = index + '-' + base; }
          }
        }
      }
      return true;
    },
    directory: () => shell.openPath(directory),
  };
}

const escape = (value) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[<>&"']/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]);
const xml = (body) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body;
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function makeDocx({ title, paragraphs, attachments }) {
  const media = [];
  const types = new Map();
  const relationships = [];
  const run = (fragment) => {
    if (fragment.image) {
      const image = fragment.image;
      const ext = path.extname(image.name).slice(1).toLowerCase();
      if (!['png', 'jpg', 'jpeg', 'gif', 'bmp'].includes(ext)) return '<w:r><w:t>' + escape(image.name) + '</w:t></w:r>';
      const number = media.length + 1, name = 'image' + number + '.' + ext;
      media.push(['word/media/' + name, assetBytes(image)]);
      types.set(ext, imageTypes[ext]);
      relationships.push('<Relationship Id="img' + number + '" Type="' + rel + '/image" Target="media/' + name + '"/>');
      const width = Math.max(24, Math.min(560, fragment.width || 320));
      const cx = Math.round(width * 9525), cy = Math.round(width * (fragment.ratio || 0.75) * 9525);
      return `<w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${number}" name="${escape(image.name)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${number}" name="${escape(image.name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${number}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }
    const style = (fragment.font ? '<w:rFonts w:ascii="' + escape(fragment.font) + '" w:hAnsi="' + escape(fragment.font) + '" w:eastAsia="' + escape(fragment.font) + '"/>' : '') +
      (fragment.bold ? '<w:b/>' : '') + (fragment.italic ? '<w:i/>' : '') + (fragment.strike ? '<w:strike/>' : '') +
      (/^[\da-f]{6}$/i.test(fragment.color) ? '<w:color w:val="' + fragment.color + '"/>' : '') +
      (fragment.size ? '<w:sz w:val="' + Math.min(200, Math.max(12, Math.round(fragment.size * 1.5))) + '"/>' : '') +
      (fragment.underline ? '<w:u w:val="single"/>' : '');
    return '<w:r><w:rPr>' + style + '</w:rPr>' + String(fragment.text ?? '').split('\n')
      .map((line) => '<w:t xml:space="preserve">' + escape(line) + '</w:t>').join('<w:br/>') + '</w:r>';
  };
  const body = [{ level: 1, fragments: [{ text: title, bold: true, size: 27 }] }, ...paragraphs].map((paragraph) => {
    const left = Math.min(9000, Math.max(0, Math.round(paragraph.indent || 0)));
    const properties = (left ? '<w:ind w:left="' + left + '"/>' : '') +
      (paragraph.level ? '<w:outlineLvl w:val="' + Math.min(8, paragraph.level - 1) + '"/>' : '');
    return '<w:p><w:pPr>' + properties + '</w:pPr>' + paragraph.fragments.map(run).join('') + '</w:p>';
  }).join('');
  const namespaces = `xmlns:w="${word}" xmlns:r="${rel}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
  return zip([
    ['[Content_Types].xml', xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + [...types].map(([ext, mime]) => '<Default Extension="' + ext + '" ContentType="' + mime + '"/>').join('') + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')],
    ['_rels/.rels', xml('<Relationships xmlns="' + pkg + '"><Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="word/document.xml"/></Relationships>')],
    ['word/document.xml', xml('<w:document ' + namespaces + '><w:body>' + body + '<w:sectPr/></w:body></w:document>')],
    ['word/_rels/document.xml.rels', xml('<Relationships xmlns="' + pkg + '">' + relationships.join('') + '</Relationships>')],
    ...media,
  ]);
}

module.exports = { fileHandlers, makeDocx };

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');

const project = path.resolve(__dirname, '..');
const packagePath = process.argv[2] ? path.resolve(process.argv[2]) : null;

async function executableFor(stage) {
  if (!packagePath) return undefined;
  if (path.extname(packagePath).toLowerCase() === '.exe') return packagePath;
  const result = spawnSync('tar.exe', ['-xf', packagePath, '-C', stage], { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || 'Cannot extract the trial ZIP.');
  const executable = path.join(stage, '寡政', '寡政.exe');
  await fs.access(executable);
  return executable;
}

async function launch(executablePath, dataDirectory) {
  await fs.mkdir(dataDirectory, { recursive: true });
  const portFile = path.join(dataDirectory, 'DevToolsActivePort');
  await fs.rm(portFile, { force: true });
  const args = [
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
  ];
  if (!executablePath) args.push(project);
  const child = spawn(executablePath || require('electron'), args, {
    env: { ...process.env, NOTES_APP_DATA_DIR: dataDirectory },
    stdio: 'ignore',
  });
  const exited = once(child, 'exit');
  let browser;
  try {
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      const endpoint = await fs.readFile(portFile, 'utf8').catch(() => '');
      const [port, socket] = endpoint.trim().split(/\r?\n/);
      if (port && socket) {
        browser = await chromium.connectOverCDP(`ws://127.0.0.1:${port}${socket}`);
        break;
      }
      if (child.exitCode !== null) throw new Error(`Electron exited with status ${child.exitCode}.`);
      await delay(150);
    }
    if (!browser) throw new Error('Electron did not start its local test connection.');
    const context = browser.contexts()[0];
    const page = context.pages()[0] || await context.waitForEvent('page');
    page.setDefaultTimeout(8_000);
    await page.locator('#today').waitFor();
    await page.locator('#first-language-dialog[open], #recover-start[open], #editor [contenteditable=true]').first().waitFor();
    return {
      page,
      async close() {
        const client = await browser.newBrowserCDPSession();
        await client.send('Browser.close').catch(() => {});
        const closed = await Promise.race([exited.then(() => true), delay(5000, false, { ref: false })]);
        if (!closed) {
          child.kill();
          await exited;
          throw new Error('Electron did not close normally.');
        }
      },
    };
  } catch (error) {
    child.kill();
    await exited.catch(() => {});
    throw error;
  }
}

function editorFields(page) {
  return page.locator('#editor [contenteditable="true"]');
}

async function testEditing(page) {
  const viewport = () => page.evaluate(() => window.innerWidth);
  const initialWidth = await viewport();
  await page.locator('#today').hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await page.waitForFunction((width) => window.innerWidth < width, initialWidth);
  await page.keyboard.press('Control+0');
  await page.waitForFunction((width) => window.innerWidth === width, initialWidth);
  await page.locator('#today').click();
  const fields = editorFields(page);
  await fields.first().click();
  await page.keyboard.insertText('第一次日誌輸入');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('下一條正文');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('同一條第二行');

  assert.equal(await fields.count(), 2, 'Enter creates a numbered item, Shift+Enter keeps the same item.');
  assert.match(await fields.nth(1).innerText(), /下一條正文\n同一條第二行/);
  assert.deepEqual(await page.locator('.editor-number').allTextContents(), ['1.', '1.']);
  await page.locator('.editor-item').first().click({ button: 'right' });
  await page.locator('#time-dialog').waitFor();
  assert.match(await page.locator('#written-time').inputValue(), /^\d{4}-\d\d-\d\dT\d\d:\d\d/);
  await page.locator('#written-time').fill('2026-01-02T03:04');
  await page.locator('#time-dialog button[value="save"]').click();

  await page.locator('#journal-date-jump').click();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const isoDate = [yesterdayDate.getFullYear(), yesterdayDate.getMonth() + 1, yesterdayDate.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
  await page.locator('#action-dialog input[type=date]').fill(isoDate);
  await page.locator('#action-dialog input[type=date]').press('Enter');
  const yesterday = editorFields(page).first();
  await yesterday.click();
  await page.keyboard.insertText('昨天補記');

  await page.locator('#new-note').click();
  await page.locator('#note-rename-title').fill('試用關鍵詞');
  await page.locator('#note-rename-title').press('Enter');
  await editorFields(page).first().click();
  await page.keyboard.insertText('關鍵詞的正文');
  await page.locator('#find-toggle').click();
  await page.locator('#find-input').fill('關鍵詞');
  await page.waitForFunction(() => document.querySelector('#find-count').textContent.includes('1'));
  await page.locator('#settings').click();
  await page.locator('#options-tab-appearance').click();
  await page.locator('#theme').selectOption('light');
  await page.locator('#settings-dialog button[value="cancel"]').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
}

async function testPersistence(page) {
  assert.equal(await page.locator('#note-list button[aria-current=page]').getAttribute('title'), '試用關鍵詞');
  assert.equal(await editorFields(page).first().innerText(), '關鍵詞的正文');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.locator('#today').click();
  const text = await page.locator('#editor').innerText();
  assert.match(text, /第一次日誌輸入/);
  assert.match(text, /同一條第二行/);
  assert.match(text, /昨天補記/);
  await page.locator('.editor-item').filter({ hasText: '第一次日誌輸入' }).click({ button: 'right' });
  assert.equal(await page.locator('#written-time').inputValue(), '2026-01-02T03:04');
  await page.locator('#time-dialog button[value="cancel"]').click();
}

async function smoke() {
  const stage = await fs.mkdtemp(path.join(project, '.smoke-'));
  const dataDirectory = path.join(stage, 'notes-data');
  let running;

  try {
    const executable = await executableFor(stage);
    running = await launch(executable, dataDirectory);
    await running.page.locator('#first-language-dialog button[value="zh-TW"]').click();
    await running.page.locator('#welcome-start').click();
    await testEditing(running.page);
    await running.close();
    running = undefined;
    await fs.access(path.join(dataDirectory, 'notes.json'));

    running = await launch(executable, dataDirectory);
    await testPersistence(running.page);
    console.log('Windows smoke passed: editing, journal dates, search, theme and persistence.');
  } finally {
    if (running) await running.close();
    assert.equal(path.dirname(stage), project);
    assert(path.basename(stage).startsWith('.smoke-'));
    await fs.rm(stage, { recursive: true, force: true, maxRetries: 5 });
  }
}

module.exports = {launch};
if (require.main === module) smoke().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

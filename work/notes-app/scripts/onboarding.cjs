const { launch } = require('./smoke.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oligarchy-onboarding-'));
  const db = path.join(dir,'notes.json');
  let app;
  try {
    app = await launch(process.argv[2],dir);
    const p = app.page;
    const failures = [];
    p.on('pageerror',err=>{console.error(err);failures.push(err.message);});
    p.on('dialog',async dialog=>{console.log('dialog',dialog.message()); await dialog.dismiss()});
    const click = selector => p.locator(selector).first().click();
    const ready = async () => {await p.locator('#editor [contenteditable=true]').first().waitFor();};
    await click('#first-language-dialog [value=en]');
    await click('#welcome-demo');
    await p.waitForSelector('body > .demo-banner');
    await ready();
    assert.match(await p.innerText('#editor'),/Follow the river/);
    const saved = await fs.readFile(db,'utf8');
    assert.doesNotMatch(saved,/Riverside journal|Transit card/);
    await click('#open-tasks');
    assert.match(await p.innerText('#task-panel'),/min/);
    await click('#tasks-ledger');
    await p.waitForSelector('#ledger-quick button');
    const balance=await p.innerText('#ledger-balance');
    await click('#ledger-quick button');
    assert.notEqual(await p.innerText('#ledger-balance'),balance);
    await click('#ledger-panel .demo-banner button');
    await p.waitForSelector('body > .demo-banner',{state:'detached'});
    await ready();
    assert.doesNotMatch(await p.innerText('#editor'),/Follow the river/);
    assert.equal(await fs.readFile(db,'utf8'),saved);
    console.log('Isolated demo, task and expense changes discarded');
    await click('#help-menu');
    await click('#help-guide');
    for(let i=0;i<5;i++){
      await p.waitForSelector('#tour-next');
      console.log(await p.innerText('#tutorial h2'));
      if(i===2) assert.match(await p.innerText('#editor'),/Follow the river/);
      if(i===3) await p.waitForSelector('#task-panel:visible');
      if(i===4) await p.waitForSelector('#ledger-panel:visible');
      await click('#tour-next');
    }
    await p.waitForSelector('body > .demo-banner',{state:'detached'});
    await ready();
    await click('#settings');
    await click('#options-tab-about');
    await click('#settings-about');
    await p.waitForFunction(()=>document.querySelector('#about-version')?.textContent.includes('1.0.44'));
    await p.keyboard.press('Escape');
    for(const locale of ['zh-CN','zh-TW','en']){
      if (!await p.locator('#settings-dialog').isVisible()) await click('#settings');
      await click('#options-tab-general');
      await p.locator('#ui-language').selectOption(locale);
      await p.waitForSelector('html[lang="'+locale+'"] #editor [contenteditable=true]');
      await click('#help-menu');
      console.log(locale,await p.innerText('#help-guide'));
      await p.keyboard.press('Escape');
    }
    assert.doesNotMatch(await fs.readFile(db,'utf8'),/Riverside journal|Transit card/);
    assert.deepEqual(failures,[]);
    await app.close(); app = null;
    app = await launch(process.argv[2],dir);
    assert.equal(await app.page.locator('#welcome[open], #first-language-dialog[open], .demo-banner').count(),0);
    console.log('Existing workspace opened directly');
  } catch (err) {
    if(app)console.log(await app.page.evaluate(()=>document.body.innerText.slice(0,530)).catch(()=>null));
    throw err;
  } finally {
    if(app) await app.close();
    await fs.rm(dir,{recursive:true,force:true,maxRetries:5});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});

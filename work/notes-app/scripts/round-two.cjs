const {launch}=require('./smoke.cjs');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const check=require('node:assert/strict');
const {createStore}=require('../storage.cjs');
const {fileHandlers}=require('../files.cjs');
const {createHash}=require('node:crypto');
async function backup(dir){
 let day=1;
 const db=createStore(dir,()=>new Date(2026,10,day));
 const files=fileHandlers(null,dir);
 const id=createHash('sha256').update('abc').digest('hex');
 const state={schemaVersion:1,settings:{},notes:[{id:'test',type:'note',title:'Example',blocks:[{id:'b',depth:0,kind:'item',html:'one'}]}],assets:{[id]:{name:'a.txt',id,data:'YWJj'}},syncCheckpoint:{test:'exclude'}};
 await db.save(state);
 for(day=1;day<=9;day++){
   state.notes[0].title='rev '+day;
   await db.save(state);await db.save(state);
 }
 const keys=await files.restoreLocal();
 check.equal(keys.length,7);check.equal(keys.at(-1),'2026-11-03');
 const sample=await files.readLocal('2026-11-09');
 check.equal(sample.notes[0].title,'rev 8');check.equal(sample.syncCheckpoint,undefined);
 check.equal(sample.assets[id].data,'YWJj');
 await db.save(sample,'import');
 check.equal((await files.readLocal('before-import')).notes[0].title,'rev 9');
 check.equal((await db.load()).notes[0].title,'rev 8');
 console.log('Rolling 7-day backups, independent pre-import backup, attachment and restore OK');
}
async function test(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'oligarchy-round2-'));
 let app;
 try{
  await backup(path.join(dir,'backups-test'));
  app=await launch(process.argv[2],path.join(dir,'demo'));
  const p=app.page;
  const errors=[];
  p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  p.on('dialog',d=>{console.log('dialog',d.message());d.dismiss()});
  const key=k=>p.keyboard.press(k);
  const click=s=>p.locator(s).first().click();
  const command=async (query,mode='Control+Shift+P')=>{
    await key(mode);await p.fill('#command-query',query);await key('Enter');
  };
  const frame=async name=>{
    if(!process.env.OLIGARCHY_QA)return;
    await p.waitForTimeout(240);
    await p.screenshot({path:path.join(process.env.OLIGARCHY_QA,name+'.png')});
  };
  const rain=async host=>{
    await p.waitForSelector(host+' > canvas.matrix-rain:visible');
    await p.waitForFunction(()=> {
      const c=document.querySelector('canvas.matrix-rain');
      return c.width>300&&c.height>300&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0);
    });
    check.equal(await p.locator('canvas.matrix-rain').count(),1);
    check.equal(await p.locator('canvas.matrix-rain').evaluate(c=>getComputedStyle(c).pointerEvents),'none');
  };
  await click('#first-language-dialog [value=en]');await click('#welcome-demo');
  await p.waitForSelector('#workspace-search',{state:'attached'});
  await click('#settings');await click('#options-tab-appearance');
  await p.selectOption('#theme','matrix');await key('Escape');
  await rain('.workspace');
  await key('F11');check.ok(!await p.isVisible('#today'));await key('Escape');
  await command('Follow the river','Control+k');
  await p.locator('#editor .editor-content').filter({hasText:'Follow the river'}).first().click();
  await p.waitForSelector('#linked-origin');
  await click('#linked-origin');
  check.ok(await p.isVisible('#return-link'));
  await click('#return-link');
  await command('Tasks');
  await rain('#task-panel');
  const quick=p.locator('.quick-task').first();
  await quick.fill('Check the timetable');await quick.press('Enter');
  check.match(await p.innerText('#task-view'),/Check the timetable/);
  await p.locator('#task-view .task-day[data-date] > button').first().click();
  await p.fill('#task-budget-minutes','15');await click('#task-budget-save');
  await p.waitForSelector('progress.over');
  check.equal(await p.locator('#task-view .task-day').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
  await frame('tasks');
  const dest=p.locator('#task-view .task-day[data-date]').nth(1);
  await p.locator('.task-card').filter({hasText:'Check the timetable'}).dragTo(dest);
  check.match(await dest.innerText(),/Check the timetable/);
  await click('#tasks-ledger');
  await rain('#ledger-panel');
  await p.waitForTimeout(130);
  const fits=()=>p.locator('.balance-strip').evaluate(el=>el.scrollWidth<=el.clientWidth+1);
  check.ok(await fits());
  if(await p.isVisible('#ledger-summary-toggle')){
    await click('#ledger-summary-toggle');
    await p.waitForSelector('#ledger-totals:visible');
    await click('#ledger-summary-toggle');
  }
  await frame('accounts');
  await click('#ledger-new');
  await p.fill('#ledger-entry [name=title]','November phone bill');
  await p.fill('#ledger-entry [name=amount]','39');
  await p.selectOption('#ledger-entry [name=period]','month');
  await p.fill('#ledger-entry [name=month]','2026-11');
  await click('#ledger-entry [type=submit]');
  await click('#ledger-filters');
  await p.fill('#ledger-from-text','2026-11-01');await p.fill('#ledger-to-text','2026-11-05');
  await click('#ledger-filters');
  await click('.entry-details');
  check.match(await p.innerText('#allocation'),/6\.50/);
  await key('Escape');
  await frame('ledger');
  await click('#ledger-privacy');
  check.ok(!/\d+\.\d\d/.test(await p.innerText('#ledger-panel')));
  await click('#ledger-privacy');
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.waitForSelector('.matrix-rain',{state:'hidden'});
  await p.emulateMedia({reducedMotion:'no-preference'});
  await rain('#ledger-panel');
  await click('#close-ledger');
  await rain('.workspace');
  await click('#settings');await click('#options-tab-appearance');
  await p.locator('.matrix-rain-settings input[type=checkbox]').uncheck();
  await key('Escape');
  await click('#open-tasks');
  check.equal(await p.isVisible('.matrix-rain'),false);
  await click('#close-tasks');
  await command('Check the timetable','Control+k');
  check.equal(await p.inputValue('#task-name'),'Check the timetable');
  await key('Escape');
  await click('#close-tasks');
  const md=await p.evaluate(async()=> {
    const m=await import('./workspace.js');
    return m.markdown([{title:'Example',blocks:[{id:'1',kind:'item',depth:0,html:'One'},{id:'2',kind:'item',depth:1,html:'Child'}]}]);
  });
  check.match(md,/1\. One\n    1\. Child/);
  await click('body > .demo-banner button');
  await p.waitForSelector('body > .demo-banner',{state:'detached'});
  const text=p.locator('#editor [contenteditable=true]').first();
  await text.click();
  const marker='saved before restoring';
  await p.keyboard.insertText(marker);
  await p.waitForTimeout(950);
  await click('#notes-tools');
  await click('#data-menu');
  await click('#local-copies');
  const selectCopy=()=>click('#action-dialog .dialog-list button');
  await selectCopy();
  await p.waitForSelector('#review-import');
  check.equal(await p.locator('#review-import tr').count(),5);
  await key('Escape');
  await p.waitForSelector('#review-import',{state:'detached'});
  check.ok((await p.innerText('#editor')).includes(marker));
  await selectCopy();
  await Promise.all([p.waitForEvent('load'),click('#confirm-import')]);
  const copies=fileHandlers(null,path.join(dir,'demo'));
  check.ok(JSON.stringify((await copies.readLocal('before-import')).notes).includes(marker));
  check.ok(!JSON.stringify((await createStore(path.join(dir,'demo')).load()).notes).includes(marker));
  console.log('Drag between dates, responsive summary, import preview cancel and restore, recovery copy OK');
  check.deepEqual(errors,[]);
  console.log('Single rain layer on all pages, reduced motion, switch, linking, search, commands, focus, quick tasks, load bars, 39/30 × 5, privacy, Markdown OK');
 }catch(e){
   if(app)console.log(await app.page.evaluate(()=>[document.querySelector('dialog[open]')?.id,document.body.innerText.slice(0,290)]).catch(()=>null));
   throw e;
 }finally{
   if(app)await app.close();
   await fs.rm(dir,{recursive:true,force:true,maxRetries:5});
 }
}
test().catch(e=>{console.error(e);process.exitCode=1});

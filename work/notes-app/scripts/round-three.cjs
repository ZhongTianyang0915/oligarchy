const {launch}=require('./smoke.cjs');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');

async function check(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'oligarchy3-'));
 let app,p;
 const errors=[];
 async function start(){
   app=await launch(process.argv[2],root);p=app.page;
   p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
   p.setDefaultTimeout(4500);
 }
 const click=s=>p.locator(s).first().click();
 const key=k=>p.keyboard.press(k);
 const wait=s=>p.waitForSelector(s,{state:'visible'});
 async function shot(name,selector){
   if(!process.env.OLIGARCHY_QA)return;
   await p.waitForTimeout(280);
   const source=selector?p.locator(selector):p;
   await source.screenshot({path:path.join(process.env.OLIGARCHY_QA,name+'.png')});
 }
 try{
   await start();
   await click('#first-language-dialog [value=en]');
   await click('#welcome-demo');
   await wait('body > .demo-banner');
   await click('#settings');
   await click('#toolbar-preferences summary');
   await p.selectOption('#pin-help-menu','menu');
   assert.equal(await p.locator('#notes-tools-panel #help-menu').count(),1);
   await p.selectOption('#pin-help-menu','auto');
   await click('#options-tab-appearance');
   await p.selectOption('#theme','matrix');
   await p.selectOption('#display-density','compact');
   assert.equal(await p.getAttribute('html','data-density'),'compact');
   await wait('.type-preview');
   await click('#options-tab-about');
   await click('#issue-report');
   assert.match(await p.inputValue('#issue-info textarea'),/Windows.*1\.0\.44/);
   await key('Escape');await key('Escape');
   const field=p.locator('#editor .editor-content').last();
   await field.click();
   await key('/');
   await wait('#insert-commands');
   await click('#slash-literal');
   await p.waitForTimeout(90);
   assert.match(await field.innerText(),/\//);
   await key('Backspace');
   await p.locator('#editor .editor-content').filter({hasText:'Follow the river'}).first().click();
   await click('#notes-tools');await click('#open-backlinks');
   await wait('#backlinks');
   await click('#backlinks-close');
   await shot('journal');
   await click('#linked-origin');
   await wait('#return-link');await shot('topic');
   await click('#return-link');
   await click('#open-tasks');
   await wait('progress.over');
   const count=await p.locator('.task-day[data-date]').count();
   await click('#tasks-tools');await click('#task-hide-empty');
   assert.ok(await p.locator('.task-day[data-date]').count()<count);
   await shot('planner');
   await click('#tasks-ledger');
   await click('#accounts-tools');await click('#ledger-charts');
   assert.equal(await p.locator('#ledger-report .category-bar').count(),2);
   assert.ok(!/Opening balance|[\u3400-\u9fff]/.test(await p.innerText('#ledger-report')));
   await shot('report','#ledger-report');
   await key('Escape');await shot('accounts');
   await click('#accounts-tools');await click('#ledger-unit');
   const amount=await p.innerText('#ledger-balance');
   await p.selectOption('#currency-code','EUR');
   await click('#currency-apply');
   assert.equal(await p.innerText('#ledger-balance'),amount.replace('CNY','EUR'));
   await click('#ledger-new');
   assert.match(await p.innerText('#ledger-entry'),/EUR/);
   await key('Escape');
   await click('#ledger-privacy');
   await click('#accounts-tools');await click('#ledger-charts');
   assert.equal(await p.locator('#ledger-report .category-bar').count(),0);
   await key('Escape');
   console.log('Toolbar, density, feedback, slash, links, dates, charts, unit and privacy OK');
   await click('#ledger-panel .demo-banner button');
   await wait('#editor [contenteditable=true]');
   await p.waitForSelector('body > .demo-banner',{state:'detached'});
   await p.evaluate(async()=>{
     const {snapshot,mergeSnapshots,reconcile,exchange}=await import('./sync.js');
     const expect=(v,l)=>{if(!v)throw Error(l)};
     const version=(html,title)=>snapshot({notes:[{id:'a',title,type:'note',blocks:[{id:'b',kind:'item',depth:0,html}]}]});
     const base=version('base','title'),a=version('local','here'),b=version('remote','there');
     const selected=mergeSnapshots(base,a,b,['remote','both']);
     expect(selected.details.length===2&&selected.data.notes[0].title==='there'&&selected.data.notes[0].blocks[0].html==='local<br>remote','merge');
     let writes=0;
     const sync=choose=>reconcile({base,local:async()=>a,read:async()=>({revision:1,payload:b}),write:async()=>{writes++;return true},apply:async()=>{},choose});
     expect(!await sync(()=>null)&&!writes,'cancel');
     expect(await sync(()=>['local','both'])&&writes===1,'confirm');
     await exchange({action:'test',key:'sb_publishable_example',project:'https://example.supabase.co'},async(url,options)=>{
        expect(url.endsWith('/auth/v1/settings')&&options.method==='GET'&&!options.body&&!options.headers.Authorization,'test connection');
        return {ok:true};
     });
   });
   console.log('Mixed per-field decisions, keep both, cancel, read-only connection probe OK');
   await p.evaluate(async()=>{
     const {mountSync}=await import('./sync-ui.js');
     const {snapshot}=await import('./sync.js');
     const version=(html,title)=>snapshot({notes:[{id:'a',title,type:'note',blocks:[{id:'b',kind:'item',depth:0,html}]}]});
     const account={user:{id:'test-user'},refresh_token:'fake',access_token:'mock'};
     const base=version('base','title'),here=version('local','here'),there=version('remote','there');
     localStorage.setItem('sync-auto','0');
     const ui=mountSync({
        getCheckpoint:()=>({project:'https://example.supabase.co',userId:'test-user',data:base}),
        getSnapshot:()=>here,
        request:async({action})=>action==='read'?[{revision:1,payload:there}]:action==='write'||action==='test'?true:account,
        persist:async next=>{window.testSaved=next},report:()=>{}
     });
     await ui.ready;
     ui.open();
   });
   await p.fill('#sync-project','https://example.supabase.co');
   await p.fill('#sync-key','sb_publishable_example');
   await click('#sync-probe');
   await p.waitForFunction(()=>document.querySelector('#sync-status').textContent.includes('Auth service reached'));
   await p.fill('#sync-email','tester@example.org');await p.fill('#sync-password','not-a-real-password');
   await click('#sync-login');await click('#sync-run');
   await wait('#sync-conflict-dialog');
   const selects=p.locator('.sync-pair select');
   assert.equal(await selects.count(),2);
   await selects.nth(0).selectOption('remote');
   await selects.nth(1).selectOption('both');
   await click('#sync-choices');
   await p.waitForFunction(()=>window.testSaved?.notes[0].blocks[0].html==='local<br>remote');
   await click('#sync-logout');await click('#sync-close');
   console.log('Interactive conflict dialog and connection test passed in isolated profile');
   await app.close();app=null;
   const db=path.join(root,'notes.json');
   const state=JSON.parse(await fs.readFile(db,'utf8'));
   state.tasks=[{title:'Missed appointment',type:'once',id:'old',date:'2020-01-02'}];
   await fs.writeFile(path.join(root,'notes.previous.json'),JSON.stringify(state));
   await fs.writeFile(db,'{INVALID');
   await start();
   await wait('#recover-start');
   assert.equal(await fs.readFile(db,'utf8'),'{INVALID');
   await click('.recovery-choices button');
   await click('#recover-confirm');
   await wait('#editor [contenteditable=true]');
   await click('#open-tasks');await click('#tasks-tools');await click('#task-triage');
   await click('.overdue-list input');await click('#overdue-next');
   await p.waitForTimeout(900);
   const after=JSON.parse(await fs.readFile(db,'utf8'));
   assert.equal(after.tasks[0].originalDate,'2020-01-02');
   assert.notEqual(after.tasks[0].date,'2020-01-02');
   assert.ok((await fs.readdir(root)).some(n=>n.startsWith('notes-damaged-')));
   assert.deepEqual(errors,[]);
   console.log('Recovery preview, preserve corrupt file, reschedule overdue tasks OK');
 }catch(e){
   if(p)console.log(await p.evaluate(()=>[document.querySelector('dialog[open]')?.id,document.body.innerText.slice(0,220)]).catch(()=>null));
   throw e;
 }finally{
   if(app)await app.close();
   await fs.rm(root,{recursive:true,force:true,maxRetries:5});
 }
}
check().catch(e=>{console.error(e);process.exitCode=1});

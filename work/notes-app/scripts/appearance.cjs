const {launch}=require('./smoke.cjs');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');

async function run(){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'oligarchy-look-'));
  let app,page;
  const errors=[];
  const start=async()=>{
    app=await launch(process.argv[2],root);
    page=app.page;
    page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
    page.setDefaultTimeout(4000);
  };
  const click=selector=>page.locator(selector).first().click();
  const esc=()=>page.keyboard.press('Escape');
  const css=(selector,prop)=>page.locator(selector).first().evaluate((n,k)=>getComputedStyle(n)[k],prop);
  const shot=async(name)=>{
    if(!process.env.OLIGARCHY_QA)return;
    await page.waitForTimeout(250);
    await page.screenshot({path:path.join(process.env.OLIGARCHY_QA,name+'.png')});
  };
  const style=async name=>{
    await click('#settings');await click('#options-tab-appearance');
    await click('#layout-style-'+name);
    assert.equal(await page.getAttribute('html','data-layout'),name);
    await esc();
  };
  const transparent='rgba(0, 0, 0, 0)';
  const lane='#task-view .task-day[data-date]';
  const label='#task-view .task-day[data-date] .column-add';
  try {
    await start();
    await click('#first-language-dialog [value=en]');
    await page.waitForSelector('#welcome[open]');
    assert.equal(await page.locator('#welcome .layout-options input').count(),4);
    assert.ok(await page.isChecked('#welcome-style-classic'));
    await click('#welcome-style-airy');
    await shot('first-run');
    await click('#welcome-demo');
    await page.waitForSelector('body > .demo-banner');
    assert.equal(await page.getAttribute('html','data-layout'),'airy');
    await click('#settings');await click('#options-tab-appearance');
    await page.selectOption('#theme','matrix');
    await shot('styles');await esc();
    await page.mouse.move(670,350);
    for(const item of ['#sidebar','#new-note','#new-folder','#trash','#library-search','#note-list [aria-current=page]']){
      assert.equal(await css(item,'backgroundColor'),transparent,item);
    }
    await shot('library');
    await page.fill('#library-search','walk');
    await page.fill('#library-search','');
    await click('#open-tasks');
    await page.waitForSelector('.matrix-rain:visible');
    await page.mouse.move(20,12);
    await page.waitForTimeout(220);
    assert.equal(await css(lane,'borderTopColor'),transparent);
    assert.equal(await css(label,'borderTopColor'),transparent);
    assert.equal(await css(label,'backgroundColor'),transparent);
    const check=page.locator('.task-card input[type=checkbox]').first();
    assert.equal(await css('.task-card input[type=checkbox]','backgroundColor'),'rgb(0, 0, 0)');
    await check.focus();await page.keyboard.press('Space');
    assert.equal(await page.locator('.task-card input:checked').count(),1);
    await check.click();
    assert.equal(await page.locator('.task-card input:checked').count(),0);
    await page.locator(lane).first().hover();await page.waitForTimeout(230);
    assert.notEqual(await css(lane,'borderTopColor'),transparent);
    await shot('airy');
    await click(lane+' .column-options');
    await click('.column-actions-menu:popover-open button');
    await page.waitForSelector('#task-budget-dialog[open]');await esc();
    await click(label);
    await page.waitForSelector('#task-dialog[open]');await esc();
    const quick=page.locator('.quick-task').first();
    await quick.fill('Library visit');await quick.press('Enter');
    assert.match(await page.innerText('#task-view'),/Library visit/);
    await click('#tasks-tools');await click('#new-task-category');
    await page.fill('#task-category-name','Study');await click('#task-category-save');
    await click('[data-category] .column-options');
    await click('.column-actions-menu:popover-open button');
    await page.fill('#task-category-name','Research');await click('#task-category-save');
    assert.match(await page.innerText('#task-view'),/Research/);
    await click('[data-category] .column-options');await click('.column-actions-menu:popover-open .lane-remove');
    await click('#task-lane-cancel');
    const dest=page.locator(lane).nth(1);
    await dest.scrollIntoViewIfNeeded();
    const row=page.locator('.task-card').filter({hasText:'Library visit'});
    const srcBox=await row.boundingBox(), dstBox=await dest.locator('h3').boundingBox();
    await page.mouse.move(srcBox.x+srcBox.width/2,srcBox.y+srcBox.height/2);
    await page.mouse.down();
    await page.mouse.move(dstBox.x+30,dstBox.y+10,{steps:12});
    await page.mouse.up();
    assert.match(await page.locator(lane).nth(1).innerText(),/Library visit/);
    await click('#tasks-ledger');await page.mouse.move(10,15);await page.waitForTimeout(230);
    assert.equal(await css('#ledger-records .task-day','borderTopColor'),transparent);
    await shot('accounts');
    await click('#close-ledger');
    for(const name of ['minimal','standard','classic']){
      await style(name);await click('#open-tasks');await page.mouse.move(20,12);
      await shot(name);
      if(name==='classic'){
        assert.equal(await page.locator('.column-options').count(),0);
        assert.notEqual(await css(label,'borderTopColor'),transparent);
      }else if(name==='standard')assert.notEqual(await css(lane,'borderTopColor'),transparent);
      else assert.match(await css(lane,'backgroundImage'),/linear-gradient/);
      await click('#close-tasks');
    }
    await click('body > .demo-banner button');
    await page.waitForSelector('body > .demo-banner',{state:'detached'});
    await page.waitForSelector('#layout-style-airy',{state:'attached'});
    assert.equal(await page.getAttribute('html','data-layout'),'airy');
    await click('#settings');await click('#options-tab-appearance');
    await page.uncheck('#layout-add');
    await page.fill('#appearance-preset-name','Air test');await click('#appearance-preset-save');
    const id=await page.inputValue('#appearance-preset');
    await click('#layout-style-classic');
    await page.selectOption('#appearance-preset','');
    await page.selectOption('#appearance-preset',id);
    assert.equal(await page.getAttribute('html','data-layout'),'airy');
    assert.equal(await page.isChecked('#layout-add'),false);
    await esc();await page.waitForTimeout(800);
    await app.close();app=null;
    await start();
    await page.waitForSelector('#layout-style-airy',{state:'attached'});
    assert.equal(await page.getAttribute('html','data-layout'),'airy');
    assert.equal(await page.locator('#welcome[open]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Verified first-run picker, all four layouts, transparent sidebar, checkboxes, menus, tasks, drag, accounts and preset persistence.');
  } finally {
    if(app)await app.close();
    await fs.rm(root,{recursive:true,force:true,maxRetries:5});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});

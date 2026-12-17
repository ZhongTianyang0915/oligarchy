const { launch } = require('./smoke.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

async function check() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oligarchy-layout-'));
  const app = await launch(process.argv[2],dir);
  const p=app.page;
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  try {
    await p.click('#first-language-dialog [value=en]');
    await p.click('#welcome-demo');
    await p.waitForSelector('body.wide-controls > .demo-banner');
    for(const [id,bar,open] of [['notes','body > header',null],['tasks','#task-panel > header','#open-tasks'],['accounts','#ledger-panel > header','#tasks-ledger']]){
      if(open)await p.click(open);
      const header=p.locator(bar);
      for(let i=0;i<4;i++)await header.locator('.section-zoom button').last().click();
      await p.waitForTimeout(220);
      assert.match(await header.innerText(),/140%/);
      const metrics=await header.evaluate(el=>[el.clientWidth,el.scrollWidth,el.offsetHeight,el.innerText.replaceAll('\n',' ')]);
      console.log(id,metrics);
      assert.ok(metrics[2]<=55 && metrics[1]<=metrics[0]+1);
      const tools='#'+id+'-tools';
      await p.click(tools);
      const panel=p.locator(tools+'-panel');
      const box=await panel.boundingBox();
      assert.ok(box.y>=0 && box.x>=0);
      assert.ok(!(await panel.innerText()).match(/[\u3400-\u9fff]/));
      await p.keyboard.press('Escape');
      assert.ok(!await panel.isVisible());
      if(id!=='notes'){
        const button=id==='tasks'?'#task-filters':'#ledger-filters';
        const input=id==='tasks'?'#task-search':'#ledger-search';
        await p.click(button);
        await p.fill(input,'zzz');
        await p.keyboard.press('Escape');
        assert.ok(!await p.isVisible(input));
        assert.ok(await p.locator(button).evaluate(e=>e.classList.contains('has-filter')));
        await p.click(button);
        await p.fill(input,'');
        await p.click(button);
      }
      if(id==='tasks'){
        await p.click(tools);
        await p.click('#task-dated-history');
        await p.click('.history-back');
        await p.waitForSelector('.history-back',{state:'hidden'});
      }
      if(id==='accounts'){
        const before=await p.innerText('#ledger-balance');
        await p.locator('.delete-record').first().click();
        await p.click('#ledger-undo');
        assert.equal(await p.innerText('#ledger-balance'),before);
        await p.click(tools);
        await p.click('#ledger-export');
        await p.waitForSelector('#ledger-export-filtered');
        await p.keyboard.press('Escape');
      }
    }
    assert.deepEqual(errors,[]);
    console.log('All three toolbars, filter indicators, history, undo and export checked');
  }finally{
    await app.close();
    await fs.rm(dir,{recursive:true,force:true,maxRetries:5});
  }
}
check().catch(err=>{console.error(err);process.exitCode=1});

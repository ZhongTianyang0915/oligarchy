// Run node ../guazheng-android/prepare.cjs first. Stub only the native bridge.
const {chromium}=require('playwright-core');
const path=require('node:path');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');

async function main(){
 const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'msedge'});
 const root=path.resolve(__dirname,'../../guazheng-android/www');
 try {
  for(const [width,lang,pico] of [[360,'en'],[392,'en'],[392,'zh-CN'],[412,'zh-TW'],[1080,'en',true]]) {
    const p=await browser.newPage({viewport:{width,height:800},isMobile:true,hasTouch:true});
    p.setDefaultTimeout(4300);
    const errors=[];
    p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
    p.on('dialog',d=>d.dismiss());
    await p.addInitScript(()=>{window.Capacitor={Plugins:{OfflineFiles:{syncAccount:async()=>({}),about:async()=>({value:'0.2.20'})}}};});
    await p.route('**/*',async route=>{
      const url=new URL(route.request().url());
      const name=path.basename(url.pathname);
      if(url.hostname!=='localhost'||!name)return route.abort();
      const file=pico&&name==='index.html'?path.join(root,'../android/app/src/pico/assets/public/index.html'):path.join(root,name);
      if(!await fs.stat(file).catch(()=>null))return route.fulfill({status:404,body:''});
      return route.fulfill({path:file});
    });
    await p.goto('http://localhost/index.html');
    try {
      await p.click('#first-language-dialog [value="'+lang+'"]');
      await p.click('#welcome-demo');
      await p.waitForSelector('body > .demo-banner');
      if(pico){
        await p.waitForSelector('link[href$="pico.css"]',{state:'attached'});
        assert.equal(await p.locator('.phone-top').count(),0);
        console.log('Wide PICO layout preserved');continue;
      }
      await p.waitForSelector('.phone-top');
      for(const [id,prefix,click,content] of [['notes','body',null,'.workspace'],['task-panel','#task-panel','#open-tasks','#task-view'],['ledger-panel','#ledger-panel','#tasks-ledger','#ledger-records']]){
        if(click)await p.click(click);
        const bar=p.locator(prefix+' > header.app-bar');
        const metrics=await bar.evaluate(b=>[...b.querySelectorAll('.phone-top,.phone-actions')].map(row=>[row.clientWidth,row.scrollWidth,row.clientHeight]));
        const y=(await p.locator(content).boundingBox()).y;
        console.log(width,lang,id,'top, actions',JSON.stringify(metrics),'content at',Math.round(y));
        assert.ok(y<270);
        assert.ok(metrics.every(([w,scroll])=>scroll<=w+1), 'Top controls must fit on one line');
        assert.equal(await bar.locator('.phone-top nav button:visible').count(),3);
        assert.equal(await bar.locator('.phone-top .section-zoom:visible').count(),1);
        for(const key of (click?['filter','more']:['more'])){
          const button='#'+id+'-'+key;
          await p.click(button);
          assert.ok(await p.isVisible(button+'-panel'));
          await p.click(button);
          assert.ok(!await p.isVisible(button+'-panel'));
        }
      }
      await p.click('#ledger-panel .demo-banner button');
      await p.waitForSelector('.demo-banner',{state:'detached'});
      await p.waitForSelector('.phone-top');
      assert.deepEqual(errors,[]);
    }catch(err){
      console.error(await p.evaluate(()=>document.body.innerText.slice(0,510)));
      throw err;
    }finally{await p.close()}
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});

// Private loopback preview with actual CAD workers; no production/profile changes.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
const root=path.resolve(import.meta.dirname,'..'),work=path.resolve(root,'../work');
const state=process.env.PAINT_HISTORY_PREVIEW||path.join(work,'paint-history-preview-20261207');
const session=JSON.parse(await fs.readFile(path.join(state,'session.json'),'utf8'));
const out=path.join(work,'paint-history-browser-evidence');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/data/qmh/satellite-plugins-20261029/dsh-satellite-drawings/.tools/playwright/chromium-1208/chrome-linux64/chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:{width:1440,height:1040},deviceScaleFactor:2});
await context.addCookies([{name:'simple_session',value:session.cookie,url:session.origin,httpOnly:true,sameSite:'Strict'}]);
const page=await context.newPage();page.setDefaultTimeout(30000);
const requests=[],errors=[],records=[],summary={scope:'actual paint workbench and isolated native CAD backend, no production changes',records};
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(request.method()==='POST'&&/\/(imports|assets)$/.test(new URL(request.url()).pathname))requests.push(new URL(request.url()).pathname);});
const check=async(name,fn)=>{await fn();records.push({name,status:'passed'});console.log('PASS '+name);};
const api=async route=>{
 const response=await context.request.get(session.origin+'/api/satellite-paint/service'+route,{headers:{'x-satellite-session':'simple-paint'}});
 assert(response.ok(),response.status()+' '+await response.text());return response.json();
};
const current=async project=>{const p=await api('/projects/'+project);return api('/projects/'+project+'/revisions/'+p.module_states.paint);};
const artifacts=async project=>({single:await api('/projects/'+project+'/paint-result'),batch:await api('/projects/'+project+'/paint-batch-result')});
const selectFace=async()=>{
 const clear=page.getByRole('button',{name:'清空选择',exact:true});if(await clear.isEnabled())await clear.click();
 const canvas=page.locator('.viewer canvas'),box=await canvas.boundingBox();assert(box);
 await canvas.click({position:{x:box.width*.5,y:box.height*.5}});
 await expect(page.getByTestId('selection-count')).not.toContainText('已选 0');
};
const generate=async offset=>{
 await page.getByLabel('保护外扩 mm',{exact:true}).fill(String(offset));
 await page.getByRole('button',{name:/^(批量生成保护区|生成保护区)$/}).click();
 await expect(page.getByTestId('execution-state')).toHaveText('图纸生成：已完成',{timeout:120000});
 await expect(page.getByRole('button',{name:'保存工程包',exact:true})).toBeEnabled();
};
const save=async()=>{await page.getByRole('button',{name:'保存工程包',exact:true}).click();await expect(page.getByRole('button',{name:'恢复工程包',exact:true})).toBeEnabled();};
try{
 await page.goto(session.origin+'/satellite-paint/?session=simple-paint');
 await expect(page.getByTestId('mode')).toHaveText('已连接');
 await check('paint imports a STEP once and generates an actual drawing',async()=>{
  await page.getByRole('button',{name:'新建工程',exact:true}).click();
  await expect(page.getByLabel('导入 STEP',{exact:true})).toBeEnabled();
  await page.getByLabel('导入 STEP',{exact:true}).setInputFiles(path.join(root,'fixtures/synthetic/simple-v1/cube.step'));
  await expect(page.getByTestId('viewer')).toHaveAttribute('data-ready','true',{timeout:120000});
  await selectFace();await generate(3);await save();
 });
 const project=(await page.getByTestId('project').textContent()).trim(),firstRevision=await current(project),firstResult=await artifacts(project);
 const beforeImports=requests.length;assert.equal(beforeImports,2);
 await page.getByRole('button',{name:'历史工程与部件方案',exact:true}).click();
 await expect(page.getByRole('heading',{name:'历史工程',exact:true})).toBeVisible();
 await check('history searches by original STEP filename and exposes paint-specific plan names',async()=>{
  await page.getByLabel('查找工程或模型',{exact:true}).fill('cube.step');
  await expect(page.locator('.history-projects li').filter({hasText:'cube.step'})).toHaveCount(1);
  await expect(page.getByLabel('新方案名称',{exact:true})).toHaveAttribute('placeholder','例如：安装板喷涂、侧板喷涂');
 });
 await check('new component plan reuses the parsed model and starts with independent parameters',async()=>{
  await page.getByLabel('新方案名称',{exact:true}).fill('侧板喷涂');
  await page.getByRole('button',{name:'同一模型新建部件方案',exact:true}).click();
  await expect(page.getByRole('button',{name:'侧板喷涂 · 当前',exact:true})).toBeVisible();
  const fresh=await current(project);assert.deepEqual(fresh.model_ref,firstRevision.model_ref);assert.deepEqual(fresh.parameters,{});assert.deepEqual(fresh.selection,[]);
  assert.equal(requests.length,beforeImports);assert.deepEqual(await artifacts(project),{single:null,batch:null});
  await expect(page.getByRole('button',{name:'恢复工程包',exact:true})).toBeDisabled();
  await selectFace();await generate(5);await save();
 });
 const secondRevision=await current(project),secondResult=await artifacts(project);
 await check('unsaved edits require an explicit discard before switching plans',async()=>{
  await page.getByLabel('保护外扩 mm',{exact:true}).fill('9');
  await page.getByRole('button',{name:'原方案',exact:true}).click();
  await expect(page.getByRole('button',{name:'放弃未提交修改并继续',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'留在当前方案',exact:true}).click();
  await expect(page.getByLabel('保护外扩 mm',{exact:true})).toHaveValue('9');
  assert.equal((await current(project)).id,secondRevision.id);
  await page.getByRole('button',{name:'原方案',exact:true}).click();
  await page.getByRole('button',{name:'放弃未提交修改并继续',exact:true}).click();
  await expect(page.getByLabel('保护外扩 mm',{exact:true})).toHaveValue('3');
  await expect(page.getByRole('button',{name:'原方案 · 当前',exact:true})).toBeVisible();
  assert.deepEqual(await artifacts(project),firstResult);assert.deepEqual((await current(project)).selection,firstRevision.selection);
  await expect(page.getByRole('button',{name:'恢复工程包',exact:true})).toBeEnabled();
 });
 await check('plan-specific drawing and saved bundle survive repeated switching',async()=>{
  await page.getByRole('button',{name:'侧板喷涂',exact:true}).click();
  await expect(page.getByLabel('保护外扩 mm',{exact:true})).toHaveValue('5');
  assert.deepEqual(await artifacts(project),secondResult);
  await expect(page.getByRole('button',{name:'恢复工程包',exact:true})).toBeEnabled();
  assert.equal(requests.length,beforeImports);
 });
 await check('another project can reopen the saved model and drawings without upload or parsing',async()=>{
  await page.getByRole('button',{name:'新建工程',exact:true}).click();
  await expect(page.getByTestId('viewer')).toHaveCount(0);
  await page.locator('.history-projects li').filter({hasText:'cube.step'}).getByRole('button',{name:'打开工程',exact:true}).click();
  await expect(page.getByTestId('viewer')).toHaveAttribute('data-ready','true');
  await expect(page.getByTestId('project')).toHaveText(project);
  await expect(page.getByLabel('保护外扩 mm',{exact:true})).toHaveValue('5');
  assert.deepEqual(await artifacts(project),secondResult);assert.equal(requests.length,beforeImports);
 });
 await check('page reload restores the active plan and its saved bundle',async()=>{
  await page.reload();await expect(page.getByTestId('viewer')).toHaveAttribute('data-ready','true');
  await expect(page.getByLabel('保护外扩 mm',{exact:true})).toHaveValue('5');
  await expect(page.getByRole('button',{name:'恢复工程包',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'历史工程与部件方案',exact:true}).click();
  await expect(page.getByRole('button',{name:'侧板喷涂 · 当前',exact:true})).toBeVisible();
  assert.deepEqual(await artifacts(project),secondResult);assert.equal(requests.length,beforeImports);
 });
 await page.screenshot({path:path.join(out,'paint-history-desktop.png'),fullPage:true});
 for(const width of [900,420])await check('history and plans fit a '+width+'px window',async()=>{
  await page.setViewportSize({width,height:1100});
  const sizes=await page.locator('html').evaluate(el=>({viewport:innerWidth,scroll:el.scrollWidth}));
  assert(sizes.scroll<=sizes.viewport+1);
  if(width===420)await page.screenshot({path:path.join(out,'paint-history-narrow.png'),fullPage:true});
 });
 await check('no browser script errors',async()=>assert.deepEqual(errors,[]));
 summary.status='passed';summary.project_id=project;summary.import_upload_requests=requests.length;
 summary.model_ref=firstRevision.model_ref;summary.plans=(await api('/projects/'+project+'/plans')).plans.map(({name,active})=>({name,active}));
}catch(error){summary.status='failed';summary.error=String(error);console.error(error);await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');await browser.close();}

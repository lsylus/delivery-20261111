import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const root=path.resolve(import.meta.dirname,'..');
const require=createRequire(process.env.THERMAL_BROWSER_PACKAGE||'/data/qmh/satellite-plugins-20261029/worktrees/workbench-ui-20261202/dsh-satellite-drawings-paint-blanket/package.json');
const {chromium,expect}=require('@playwright/test');
const origin=JSON.parse(await fs.readFile(path.join(root,'runtime/preview/ready.json'),'utf8')).origin;
const input=JSON.parse(await fs.readFile(path.join(root,'runtime/http-evidence/summary.json'),'utf8'));
const out=path.join(root,'runtime/browser-evidence');await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/data/qmh/satellite-plugins-20261029/dsh-satellite-drawings/.tools/playwright/chromium-1208/chrome-linux64/chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const context=await browser.newContext({viewport:{width:1500,height:1100},deviceScaleFactor:2}),page=await context.newPage();
page.setDefaultTimeout(30000);const errors=[],records=[];page.on('pageerror',error=>errors.push(error.message));
const check=async(name,fn)=>{await fn();records.push({name,status:'passed'});console.log('PASS '+name);};
const summary={records,scope:'actual thermal service and real COMSOL result; no simulated solver response'};
try{
 await page.goto(origin+'/satellite-thermal/?sessionId=thermal-preview');
 await expect(page.getByRole('status')).toHaveText('COMSOL 已就绪');
 await check('updated workbench preserves existing history selection and project binding',async()=>{
  await expect(page.getByRole('heading',{name:'卫星热设计',exact:true})).toBeVisible();
  const select=page.getByLabel('关联当前会话的项目');await expect(select).toHaveValue(input.project_id);
  const options=await select.locator('option').evaluateAll(elements=>elements.filter(x=>x.value).map(x=>({id:x.value,label:x.textContent})));
  assert(options.length>=2);
  const another=options.find(x=>x.id!==input.project_id);
  await select.selectOption(another.id);await expect(select).toHaveValue(another.id);
  await select.selectOption(input.project_id);await expect(select).toHaveValue(input.project_id);
 });
 await check('three-dimensional model and topology load using the real imported assembly',async()=>{
  await page.getByRole('button',{name:'02 热模型',exact:true}).click();
  await expect(page.locator('.three-container canvas')).toBeVisible();
  await expect(page.getByText('正在载入三维模型',{exact:true})).toHaveCount(0);
  const box=await page.locator('.three-container canvas').boundingBox();assert(box.width>100&&box.height>100);
  await page.screenshot({path:path.join(out,'model-desktop.png'),fullPage:true});
 });
 await check('COMSOL completed job shows actual temperatures, native field and net heat balance',async()=>{
  await page.getByRole('button',{name:/^04 运行与结果/}).click();
  await page.getByRole('button',{name:'温度与检查',exact:true}).click();
  await expect(page.getByText('COMSOL 温度云图',{exact:true})).toBeVisible();
  await expect(page.getByLabel('实际节点温度范围',{exact:true})).toBeVisible();
  await expect(page.getByText('边界净散热',{exact:true})).toBeVisible();
  await expect(page.getByText('已回读收支',{exact:true})).toBeVisible();
  const table=page.locator('.results-card table');await expect(table.locator('tbody tr')).toHaveCount(3);
  for(const stat of input.result.components)await expect(table).toContainText((stat.meanK-273.15).toFixed(2));
  await expect(page.getByRole('link',{name:/^solved\.mph/})).toBeVisible();
  await expect(page.getByText('源几何的三角化预览，非 NX 有限元网格',{exact:true})).toHaveCount(0);
  await page.locator('.results-card').screenshot({path:path.join(out,'comsol-result-desktop.png')});
 });
 await check('native MPH artifact is downloadable through the authenticated service boundary',async()=>{
  const link=page.getByRole('link',{name:/^solved\.mph/});
  const response=await context.request.get(new URL(await link.getAttribute('href'),origin).href);
  assert(response.ok());const bytes=await response.body();assert.equal(bytes.subarray(0,2).toString(),'PK');assert(bytes.length>10000);
 });
 await check('refresh restores saved project and result without importing geometry',async()=>{
  const imports=[];page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/geometry'))imports.push(request.url());});
  await page.reload();await expect(page.getByLabel('关联当前会话的项目')).toHaveValue(input.project_id);
  await page.getByRole('button',{name:/^04 运行与结果/}).click();await page.getByRole('button',{name:'温度与检查',exact:true}).click();
  await expect(page.getByText('COMSOL 温度云图',{exact:true})).toBeVisible();assert.deepEqual(imports,[]);
 });
 for(const width of [900,540,420,375])await check('workbench and result controls fit '+width+'px',async()=>{
  await page.setViewportSize({width,height:1100});
  const sizes=await page.locator('html').evaluate(el=>({width:innerWidth,scroll:el.scrollWidth}));
  assert(sizes.scroll<=sizes.width+1);
  if(width===420)await page.screenshot({path:path.join(out,'thermal-mobile.png'),fullPage:true});
 });
 await check('browser reports no script errors',async()=>assert.deepEqual(errors,[]));
 summary.status='passed';summary.project_id=input.project_id;
}catch(error){summary.status='failed';summary.error=String(error);console.error(error);await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');await browser.close();}

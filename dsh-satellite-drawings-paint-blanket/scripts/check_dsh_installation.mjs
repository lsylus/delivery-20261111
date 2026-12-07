// Actual DSH Connection/SessionStore/ToolsService and drawing backend; model
// decision and conversation submission are simulated, never a live 9999 chat.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';

const root=path.resolve(import.meta.dirname,'..'),runtime=process.env.DSH_TEST_RUNTIME||'/data/lbk/codex_web/deepseek-harness-no-history';
const nodeRoot=path.resolve(root,'../work'),work=await fs.mkdtemp(path.join(nodeRoot,'dsh-installation-'));
const out=path.join(nodeRoot,'dsh-installation-evidence');await fs.mkdir(out,{recursive:true});
const requireHost=createRequire(path.join(runtime,'apps/cli/package.json'));
const hostImport=async name=>import(pathToFileURL(requireHost.resolve(name)).href);
const {Context}=await hostImport('@deepseek-ai/cordis'),{default:WebServer}=await hostImport('@deepseek-ai/dsh-host-webserver');
const Connection=await import(pathToFileURL(path.join(runtime,'packages/client/connection/lib/index.js')));
const {SessionStore}=await hostImport('@deepseek-ai/dsh-session'),{ToolsService}=await hostImport('@deepseek-ai/dsh-tools');
const python=process.env.DSH_TEST_PYTHON||path.join(root,'.venv/bin/python'),backendRoot=path.join(work,'backend');
const runPython=args=>{const result=spawnSync(python,args,{cwd:root,encoding:'utf8',env:{...process.env,TMPDIR:work,PYTHONPYCACHEPREFIX:path.join(work,'pycache')}});if(result.status!==0)throw Error(result.stderr||result.stdout);return result.stdout;};
runPython(['scripts/host_backend.py','--root',backendRoot,'init']);
await build({entryPoints:[path.join(root,'tests/e2e/dsh-installation-host.tsx')],outfile:path.join(work,'host.js'),bundle:true,platform:'browser',format:'iife'});
const log=await fs.open(path.join(out,'backend.log'),'w');
const backend=spawn(python,['scripts/serve_host.py','--config',path.join(backendRoot,'config.json'),'--ready-file',path.join(work,'ready.json'),'--port','0'],{cwd:root,stdio:['ignore',log.fd,log.fd],env:{...process.env,TMPDIR:work,PYTHONPYCACHEPREFIX:path.join(work,'pycache')}});
const ctx=new Context(),records=[],summary={scope:'actual DSH services and signed native tools, real backend; synthetic account, simulated agent choice and conversation submit; no live 9999',records,work};
let browser,sessionScope;
const check=async(name,fn)=>{await fn();records.push({name,status:'passed'});console.log('PASS '+name);};
try{
 for(let i=0;i<300;i++){try{await fs.access(path.join(work,'ready.json'));break;}catch{if(backend.exitCode!==null)throw Error('isolated backend exited');await new Promise(resolve=>setTimeout(resolve,100));}}
 const ready=JSON.parse(await fs.readFile(path.join(work,'ready.json'),'utf8')),serviceUrl=`http://127.0.0.1:${ready.port}`;
 const user='dsh-installation-test',home=path.join(work,'users',createHash('sha256').update(user).digest('hex'),'home');
 await fs.mkdir(home,{recursive:true,mode:0o700});await fs.writeFile(path.join(home,'private-plugin-context.json'),JSON.stringify({userId:user,home,harnessRoot:runtime}),{mode:0o600});
 ctx.provide('profileContext',{name:'web',home,dir:path.join(home,'profiles/web'),installAnchor:path.join(runtime,'apps/cli/package.json'),cwd:work,startedBundles:[],overlays:[]});
 const credentials=new Map();ctx.provide('credentials',{async modifyRecord(key,update){const value=await update(credentials.get(key));if(value)credentials.set(key,value);return credentials.get(key);}});
 ctx.provide('systemPrompt',{tools(){return()=>{};}});
 await ctx.plugin(WebServer,{host:'127.0.0.1',port:0}).await();await ctx.plugin(Connection).await();await ctx.plugin(SessionStore).await();await ctx.plugin(ToolsService).await();
 let session;sessionScope=ctx.inject(['sessions'],scope=>{session=scope.sessions.create('dsh-installation-test-chat',{meta:{cwd:work}});});await sessionScope.await();
 const origin=ctx.webServer.getOrigin();
 ctx.webServer.register({kind:'exact',path:'/',handler:(req,res)=>{if(ctx.connection.authorizeIndex(req,res))res.end('isolated DSH selection test');}});
 ctx.webServer.register({kind:'exact',path:'/host.js',handler:async(req,res)=>{if(ctx.connection.requestRejection(req)){res.writeHead(401);return res.end();}res.setHeader('content-type','application/javascript');res.end(await fs.readFile(path.join(work,'host.js')));}});
 ctx.webServer.register({kind:'exact',path:'/host',handler:(req,res)=>{if(ctx.connection.requestRejection(req)){res.writeHead(401);return res.end();}res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body style="margin:0"><div id="root"></div><script src="/host.js"></script></body></html>');}});
 const login=await fetch(ctx.connection.authenticatedUrl(origin+'/'),{redirect:'manual'});assert.equal(login.status,303);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const plugin=await import(pathToFileURL(path.join(root,'plugins/blanket/plugin/lib/index.mjs')));await ctx.plugin(plugin,{serviceUrl,tenant:'xingqiao-9999'}).await();
 const infoResponse=await fetch(origin+'/api/satellite-blanket/host-info',{headers:{cookie}});assert.equal(infoResponse.status,200);const info=await infoResponse.json();
 const publicFile=path.join(work,'host-public.json');await fs.writeFile(publicFile,JSON.stringify(info));runPython(['scripts/host_backend.py','--root',backendRoot,'enroll','--public-info',publicFile,'--user',user]);
 const api=async(route,options={})=>{
  const response=await fetch(origin+'/api/satellite-blanket/service'+route,{method:options.method||'GET',headers:{cookie,'x-satellite-session':session.id,...(options.method?{origin,'content-type':'application/json'}:{}),...options.headers},body:options.body===undefined?undefined:Buffer.isBuffer(options.body)?options.body:JSON.stringify(options.body)});
  const value=await response.json();if(!response.ok)throw Error(response.status+' '+JSON.stringify(value));return value;
 };
 const execute=async(name,args,exec={agent:{id:session.id,session},signal:new AbortController().signal})=>ctx.tools.get('satellite_blanket_'+name).execute(args,exec);
 const wait=async id=>{for(let i=0;i<1800;i++){const value=await execute('run',{run_id:id,action:'status'});if(['succeeded','failed','cancelled'].includes(value.state)){assert.equal(value.state,'succeeded',JSON.stringify(value.error));return value;}await new Promise(resolve=>setTimeout(resolve,100));}throw Error('native preview timed out');};
 await check('new installation tools register with the actual DSH schema compiler',async()=>{assert(ctx.tools.get('satellite_blanket_installation_candidates'));assert(ctx.tools.get('satellite_blanket_select_installation'));assert.equal(ctx.tools.get('satellite_paint_select_installation'),undefined);});
 const project=await api('/projects',{method:'POST',body:{name:'TEST-qmh-dsh-installation',module:'blanket'}});
 await api('/sessions/'+session.id+'/binding',{method:'PUT',body:{session_id:session.id,module:'blanket',project_id:project.id,expected_revision:'empty'}});
 const step=await fs.readFile(path.join(root,'fixtures/synthetic/simple-v1/cube.step'));
 const asset=await api(`/projects/${project.id}/assets`,{method:'POST',body:step,headers:{'content-type':'application/step','x-filename':'cube.step'}});
 await wait((await api(`/projects/${project.id}/imports`,{method:'POST',body:{asset_id:asset.id,main_file:asset.filename,format_options:{},expected_revision:'empty',idempotency_key:'dsh-selection-import'}})).run_id);
 await check('native discovery reads actual imported STEP faces without inventing a target',async()=>{const result=await execute('installation_candidates',{});assert.equal(result.status,'target_required');assert(result.objects.length>0);});
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/data/qmh/satellite-plugins-20261029/dsh-satellite-drawings/.tools/playwright/chromium-1208/chrome-linux64/chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({viewport:{width:1440,height:1040},deviceScaleFactor:2}),split=cookie.indexOf('=');await context.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin,httpOnly:true,sameSite:'Strict'}]);
 const page=await context.newPage();page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/host?session='+encodeURIComponent(session.id));const app=page.frameLocator('iframe');
 const screenshot=async name=>{
  await app.locator('body').evaluate(()=>scrollTo(0,0));
  const height=await app.locator('main').evaluate(element=>Math.ceil(element.getBoundingClientRect().height)+2);
  await page.locator('iframe').evaluate((element,height)=>{element.style.flex='none';element.style.height=height+'px';element.parentElement.style.height=height+'px';element.parentElement.parentElement.style.height=height+'px';},height);
  await app.locator('main').screenshot({path:path.join(out,name)});
 };

 await expect(app.getByTestId('viewer')).toHaveAttribute('data-ready','true',{timeout:120000});
 await check('high DPI canvas fits the visible viewport without cropping the model',async()=>{
  const viewer=await app.getByTestId('viewer').boundingBox(),canvas=await app.locator('.viewer canvas').boundingBox();
  assert(Math.abs(viewer.width-canvas.width)<1);assert(Math.abs(viewer.height-canvas.height)<1);
 });
 const canvas=app.locator('.viewer canvas'),box=await canvas.boundingBox();await canvas.click({position:{x:box.width*.5,y:box.height*.5}});
 await check('workbench can request a DSH turn with live selected objects and user requirements',async()=>{
  await expect(app.getByTestId('selection-count')).not.toContainText('包覆对象 0');
  await app.getByText('选面要求（可选）',{exact:true}).click();await app.getByLabel('选面要求',{exact:true}).fill('底面是安装侧，保持底部开口，其它外表面包覆。');
  await app.getByRole('button',{name:'交给 DSH 规划包覆',exact:true}).click();await expect(page.getByTestId('submitted-count')).toHaveText('1');
  await expect(page.getByTestId('submitted-request')).toContainText('请使用包覆插件');await expect(page.getByTestId('submitted-request')).toContainText('底面是安装侧');
 });
 let selected;
 await check('registered DSH tools select a real candidate and run a version-bound native preview',async()=>{
  const initial=await execute('installation_candidates',{});assert.equal(initial.status,'candidates');
  const detection=await execute('operation',{operation:'blanket.detect_installation',parameters:{target_instances:initial.target_instances,excluded_instances:initial.excluded_instances,maximum_gap_mm:.1}});await wait(detection.run_id);
  const result=await execute('installation_candidates',{contact_run_id:detection.run_id});assert.equal(result.candidate_count,6);assert.equal(result.contact_status,'none');
  const candidate=result.candidates.find(candidate=>candidate.normal[2]<-.99);assert(candidate);selected=candidate;
  const request={project_id:result.project_id,expected_revision:result.expected_revision,candidate_id:candidate.candidate_id,target_instances:result.target_instances,excluded_instances:result.excluded_instances,reason:'合成方盒的下表面是要求中的底部安装侧，法向为 -Z；采用该真实平面并保持开口。'};
  const submitted=await execute('select_installation',request);assert.equal(submitted.status,'preview_submitted');await wait(submitted.run_id);
  await assert.rejects(execute('select_installation',request),/installation_revision_changed/);
 });
 await check('native selection synchronizes into the open workbench and highlights the chosen face',async()=>{
  await expect(app.getByTestId('blanket-3d')).toHaveAttribute('data-installation-face',selected.entity_id,{timeout:30000});
  await expect(app.getByTestId('feature-summary')).toBeVisible();await expect(app.getByTestId('installation-face')).toContainText('安装面已确定');
  await app.locator('.control-group').first().locator(':scope > summary').click();
  await screenshot('dsh-selected-desktop.png');
 });
 await check('incoming DSH revisions preserve an unsaved local parameter until explicitly loaded',async()=>{
  await app.getByLabel('尺寸放量系数',{exact:true}).fill('1.08');
  const current=await api('/projects/'+project.id),revision=await api(`/projects/${project.id}/revisions/${current.module_states.blanket}`);
  await api(`/projects/${project.id}/revisions`,{method:'POST',body:{expected_revision:revision.id,model_ref:revision.model_ref,parameters:{...revision.parameters,piece_limit:11},selection:revision.selection,overrides:revision.overrides}});
  await expect(app.getByRole('button',{name:'加载聊天更新',exact:true})).toBeVisible({timeout:10000});await expect(app.getByLabel('尺寸放量系数',{exact:true})).toHaveValue('1.08');
  await app.getByRole('button',{name:'加载聊天更新',exact:true}).click();await expect(app.getByLabel('尺寸放量系数',{exact:true})).toHaveValue('1.05');
 });
 await check('the DSH request never sends or replaces an existing chat draft',async()=>{
  await page.getByTestId('chat-draft').fill('保留这条尚未发送的用户草稿');await app.getByRole('button',{name:'交给 DSH 规划包覆',exact:true}).click();
  await expect(app.getByRole('alert')).toContainText('聊天输入框已有内容');await expect(page.getByTestId('chat-draft')).toHaveValue('保留这条尚未发送的用户草稿');await expect(page.getByTestId('submitted-count')).toHaveText('1');
 });
 await check('expired execution signals cannot inspect or select a face',async()=>{const abort=new AbortController();abort.abort();await assert.rejects(execute('installation_candidates',{}, {agent:{id:session.id,session},signal:abort.signal}));});
 for(const width of [900,540,420,375])await check('DSH controls fit '+width+'px sidebar width',async()=>{await page.setViewportSize({width,height:1100});const sizes=await app.locator('html').evaluate(element=>({width:innerWidth,scroll:element.scrollWidth}));assert(sizes.scroll<=sizes.width+1);if(width===420)await screenshot('dsh-selection-narrow.png');});
 await check('no browser script errors',async()=>assert.deepEqual(errors,[]));
 summary.status='passed';
}catch(error){summary.status='failed';summary.error=String(error);console.error(error);if(browser)for(const context of browser.contexts())for(const page of context.pages())await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{
 await browser?.close();await ctx.fiber.dispose();
 if(backend.exitCode===null&&backend.signalCode===null){backend.kill('SIGTERM');await new Promise(resolve=>backend.once('exit',resolve));}
 await log.close();summary.all_resources_stopped=true;await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
}

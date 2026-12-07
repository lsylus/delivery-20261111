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
const nodeRoot=path.resolve(root,'../work'),work=await fs.mkdtemp(path.join(nodeRoot,'dsh-coverage-'));
const out=path.join(nodeRoot,'dsh-coverage-evidence');await fs.mkdir(out,{recursive:true});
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
 const motorFile=process.env.DSH_MOTOR_STEP||path.join(work,'motor.step');
 if(!process.env.DSH_MOTOR_STEP)runPython(['-c',"import cadquery as cq; cq.Shape.importBrep("+JSON.stringify(path.join(root,'fixtures/real-derived/b13/motor.brep'))+").exportStep("+JSON.stringify(motorFile)+")"]);
 const step=await fs.readFile(motorFile);
 const asset=await api(`/projects/${project.id}/assets`,{method:'POST',body:step,headers:{'content-type':'application/step','x-filename':'motor.step'}});
 await wait((await api(`/projects/${project.id}/imports`,{method:'POST',body:{asset_id:asset.id,main_file:asset.filename,format_options:{},expected_revision:'empty',idempotency_key:'dsh-selection-import'}})).run_id);
 await check('native discovery reads actual imported STEP faces without inventing a target',async()=>{const result=await execute('installation_candidates',{});assert.equal(result.status,'target_required');assert(result.objects.length>0);});

 await check('coverage tool is compiled by the actual DSH native schema compiler',async()=>{assert(ctx.tools.get('satellite_blanket_coverage_candidates'));});
 const objects=await execute('installation_candidates',{}),targets=[objects.objects[0].instance_id],scope={target_instances:targets,excluded_instances:[]};
 const mounts=await execute('installation_candidates',{...scope,limit:50});
 const mounting=mounts.candidates.find(c=>Math.abs(c.centroid_mm[0]-384)<1e-5&&c.area_mm2>5000);
 assert(mounting,'actual motor flange installation plane missing');
 const priorHead=(await api('/projects/'+project.id)).module_states.blanket;
 const submitted=await execute('coverage_candidates',scope);
 await wait(submitted.run_id);
 const catalog=await execute('coverage_candidates',{...scope,scope_run_id:submitted.run_id,limit:50});
 await check('native feature analysis is read-only and resolves one solid into eight candidates',async()=>{
  assert.equal((await api('/projects/'+project.id)).module_states.blanket,priorHead);
  assert.equal(catalog.feature_count,8);assert.equal(new Set(catalog.features.map(f=>f.instance_id)).size,1);
  assert(catalog.features.every(f=>f.source_refs.length>0));
 });
 const excluded=catalog.features.filter(f=>f.label.startsWith('Axial stage'));
 assert.equal(excluded.length,2);
 const request={...scope,project_id:project.id,expected_revision:mounts.expected_revision,candidate_id:mounting.candidate_id,
  scope_run_id:submitted.run_id,excluded_features:excluded.map(f=>f.candidate_id),
  reason:'按用户要求：圆筒机身、法兰侧壁与背部、两个径向端子包覆；方形法兰安装侧、输出轴及同轴凸台保持露出。'};
 const selected=await execute('select_installation',request);await wait(selected.run_id);
 let cover=await api('/projects/'+project.id+'/blanket-result');
 await check('signed DSH tool selection exposes axial features while preserving both radial terminals',async()=>{
  assert.equal(cover.blanket.feature_composite.excluded_features.length,2);
  assert.equal(cover.blanket.feature_composite.features.filter(f=>f.label.startsWith('Radial')).length,4);
  assert.equal(cover.blanket.checks.find(c=>c.id==='coverage').observed.outside_volume_mm3,0);
  assert.equal(cover.blanket.manufacturing_summary.piece_limit,10);
  assert.equal(cover.blanket.manufacturing_summary.pieces_per_layer,15);
  assert.equal(cover.blanket.status,'failed');
 });
 await check('prior scope and installation decisions cannot be replayed against a changed revision',async()=>{
  await assert.rejects(execute('select_installation',request),/installation_revision_changed/);
  await assert.rejects(execute('coverage_candidates',{...scope,scope_run_id:submitted.run_id}),/coverage_revision_changed|coverage_scope_changed/);
 });
 const current=await api('/projects/'+project.id),revision=await api('/projects/'+project.id+'/revisions/'+current.module_states.blanket);
 const correction=await execute('operation',{operation:'blanket.generate',parameters:{...revision.parameters,piece_limit:20}});
 await wait(correction.run_id);
 cover=await api('/projects/'+project.id+'/blanket-result');
 const net=await api('/projects/'+project.id+'/blanket-net');
 await check('explicit user parameter correction retains the selected scope and creates an unfoldable net',async()=>{
  assert.equal(cover.blanket.manufacturing_summary.piece_limit,20);
  assert.equal(cover.blanket.feature_composite.excluded_features.length,2);
  assert.equal(net.net.pieces.length,15);assert.equal(net.net.foldback.status,'pass');
 });
 const fresh=await execute('coverage_candidates',scope);await wait(fresh.run_id);
 const refreshed=await execute('coverage_candidates',{...scope,scope_run_id:fresh.run_id,limit:50});
 await check('follow-up dialogue can inspect fresh candidates for the current model revision',async()=>{
  assert.deepEqual(refreshed.features.map(f=>f.candidate_id),catalog.features.map(f=>f.candidate_id));
  assert.equal(refreshed.current_parameters.excluded_features.length,2);
 });
 summary.scope='Real DSH services, native schema compilation, signed host authorization and CAD backend; controlled tool choices, no live LLM decision or production installation';
 summary.coverage={source_bytes:step.length,features:catalog.feature_count,retained_features:6,excluded_features:2,pieces:15};
 summary.status='passed';
}catch(error){summary.status='failed';summary.error=String(error);console.error(error);process.exitCode=1;}
finally{
 await ctx.fiber.dispose();
 if(backend.exitCode===null&&backend.signalCode===null){backend.kill('SIGTERM');await new Promise(resolve=>backend.once('exit',resolve));}
 await log.close();
 await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');
}

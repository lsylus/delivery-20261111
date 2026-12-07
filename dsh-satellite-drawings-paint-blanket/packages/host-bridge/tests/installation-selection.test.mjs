import assert from 'node:assert/strict';
import test from 'node:test';
import {callTool,toolCatalog} from '../src/commands.mjs';
import {automaticInstallationFrame} from '../src/installation-frame.mjs';
import {nativeToolParameters} from '../src/tool-parameters.mjs';
import {attachChat,acceptChat} from '../src/chat-bridge.mjs';

const modelRef={project_id:'project-1',model_id:'model-1',model_revision:1,assembly_digest:'a'.repeat(64)};
const face=(entity,normal,center,instance='body')=>({...modelRef,instance_id:instance,entity_kind:'face',entity_id:entity,signature:{type:'PLANE',area_mm2:100,normal,centroid_mm:center,adjacency:[]}});
const planes=[face('bottom',[0,0,-1],[5,5,0]),face('top',[0,0,1],[5,5,10]),face('left',[-1,0,0],[0,5,5]),face('right',[1,0,0],[10,5,5]),face('front',[0,-1,0],[5,0,5]),face('back',[0,1,0],[5,10,5])];
const support=face('support',[0,0,1],[5,5,-.05],'support');
function fixture(){
 const map={model_ref:modelRef,glb_sha256:'b'.repeat(64),faces:[...planes,support].map(face_ref=>({face_ref}))};
 const model={snapshot:{model_ref:modelRef,instances:[{instance_id:'body',name:'电机 / flange',parent_instance_id:'assembly'},{instance_id:'support',name:'安装板',parent_instance_id:'assembly'}]},artifacts:[{id:'mesh-map',relative_storage_path:'published/import/mesh-map.json'},{id:'glb',relative_storage_path:'published/import/model.glb',sha256:'b'.repeat(64)}]};
 const revision={id:'revision-1',model_ref:modelRef,selection:[],overrides:[],parameters:{},document_edits:[]};
 const identity={module:'blanket',owner_id:'owner-1',session_id:'session-1'};
 const calls=[];
 const coverage={schema_version:1,revision_id:'revision-1',model_ref:modelRef,target_instances:['body'],excluded_instances:[],features:[{candidate_id:'scope-'+'c'.repeat(32),instance_id:'body',kind:'cylinder',label:'Axial stage 1',parameters:{radius_mm:10},bounds_mm:{minimum:[0,0,0],maximum:[1,1,1]},source_refs:[planes[1]]}],guidance:'按用户要求选择'};
 const coverageRun={operation:'blanket.analyze_scope',state:'succeeded',artifacts:[{id:'scope-artifact',role:'coverage_scope',revision_id:'revision-1'}]};
 const api=async(route,options={})=>{
  calls.push({route,...options});
  if(route.endsWith('/models/model-1'))return model;
  if(route==='/artifacts/mesh-map')return map;
  if(route==='/runs/scope-1')return coverageRun;
  if(route==='/artifacts/scope-artifact')return coverage;
  if(route==='/runs/contact-1')return {operation:'blanket.detect_installation',state:'succeeded',artifacts:[{id:'contact-artifact',role:'installation_detection',revision_id:'revision-1'}]};
  if(route==='/artifacts/contact-artifact')return {status:'unique',revision_id:'revision-1',model_ref:modelRef,target_instances:['body'],excluded_instances:[],candidates:[{target_face_ref:planes[0],gap_mm:.05,contact_area_mm2:100,support_face_refs:[support]}]};
  if(route.endsWith('/operations'))return {run_id:'preview-run'};
  throw Error('Unexpected fixture path '+route);
 };
 const context=async()=>({identity,revision,api});
 const invoke=(name,args)=>callTool('blanket',{name:'satellite_blanket_'+name,arguments:args},context);
 return {identity,revision,map,model,calls,invoke,context,coverage,coverageRun};
}
const scope={target_instances:['body'],excluded_instances:[]};
const choose=(candidate,extra={})=>({...scope,project_id:'project-1',expected_revision:'revision-1',candidate_id:candidate.candidate_id,reason:'用户要求以底部法兰为安装侧，安装面保持露出。',...extra});

test('DSH can discover named objects before a target is selected',async()=>{
 const f=fixture(),result=await f.invoke('installation_candidates',{});
 assert.equal(result.status,'target_required');assert.equal(result.candidate_count,0);assert.equal(result.objects.length,2);assert.match(result.objects[0].name,/电机/);
 assert(!f.calls.some(call=>call.method==='POST'));
});
test('candidate list contains exact native planes, supports pagination, and never picks by area',async()=>{
 const f=fixture(),result=await f.invoke('installation_candidates',{...scope,limit:2});
 assert.equal(result.candidate_count,6);assert.equal(result.candidates.length,2);assert.equal(result.next_offset,2);assert.equal(result.contact_status,'not_checked');
 assert(result.candidates.every(candidate=>candidate.face_ref.instance_id==='body'&&candidate.face_ref.signature.type==='PLANE'));
 assert.match(result.guidance,/不代表安装面判断/);assert(!f.calls.some(call=>call.method==='POST'));
});
test('completed revision-bound assembly contact evidence is associated with its real candidate',async()=>{
 const f=fixture(),result=await f.invoke('installation_candidates',{...scope,contact_run_id:'contact-1'});
 assert.equal(result.contact_status,'unique');assert.equal(result.candidates[0].entity_id,'bottom');assert.equal(result.candidates[0].assembly_contact.gap_mm,.05);
 f.revision.id='revision-2';await assert.rejects(f.invoke('installation_candidates',{...scope,contact_run_id:'contact-1'}),/installation_contact_revision_changed/);
});
test('selected candidate submits a version-bound preview with shared installation coordinates',async()=>{
 const f=fixture(),candidates=await f.invoke('installation_candidates',scope),bottom=candidates.candidates.find(candidate=>candidate.entity_id==='bottom');
 const result=await f.invoke('select_installation',choose(bottom));
 assert.equal(result.status,'preview_submitted');assert.equal(result.run_id,'preview-run');assert.equal(result.manufacturing_approved,false);assert.match(result.next_step,/等待 succeeded/);
 const request=JSON.parse(f.calls.find(call=>call.method==='POST').body);
 assert.equal(request.operation,'blanket.generate');assert.equal(request.expected_revision,'revision-1');assert.deepEqual(request.parameters.installation_face,planes[0]);
 assert.deepEqual(request.parameters.installation_frame,JSON.parse(JSON.stringify(automaticInstallationFrame(planes[0],planes,['body'],[]))));
 assert.deepEqual(request.parameters.installation_frame.z_axis.map(x=>x||0),[0,0,1]);assert.equal(request.parameters.rule_version,'blanket-v1');assert.equal(request.parameters.allowance.factors[0],1.05);
 assert(!f.calls.some(call=>call.route.includes('export')||call.route.includes('review')));
});
for(const [name,mutation] of [
 ['stale revision',(_f,args)=>{args.expected_revision='old-revision';}],
 ['another project',(_f,args)=>{args.project_id='other-project';}],
 ['another session',(f)=>{f.identity.session_id='another-session';}],
 ['another owner',(f)=>{f.identity.owner_id='another-owner';}],
 ['changed source geometry',(f)=>{f.map.faces[0].face_ref={...planes[0],signature:{...planes[0].signature,area_mm2:101}};}],
 ['excluded target',(_f,args)=>{args.excluded_instances=['body'];}],
 ['invented candidate',(_f,args)=>{args.candidate_id='mount-'+'0'.repeat(32);}],
 ['missing reason',(_f,args)=>{args.reason=' ';}],
 ['extra fields',(_f,args)=>{args.script='arbitrary code';}]
])test('installation choice rejects '+name+' before submitting work',async()=>{
 const f=fixture(),list=await f.invoke('installation_candidates',scope),args=choose(list.candidates.find(candidate=>candidate.entity_id==='bottom'));
 mutation(f,args);await assert.rejects(f.invoke('select_installation',args));assert(!f.calls.some(call=>call.method==='POST'));
});
test('unknown and duplicate targets, invalid mapping and non-finite planes are rejected',async()=>{
 const f=fixture();await assert.rejects(f.invoke('installation_candidates',{target_instances:['missing']}),/installation_target_unknown/);
 await assert.rejects(f.invoke('installation_candidates',{target_instances:['body','body']}),/invalid_installation_scope/);
 await assert.rejects(f.invoke('installation_candidates',{...scope,limit:500}),/invalid_installation_page/);
 f.map.faces[0].face_ref={...planes[0],signature:{...planes[0].signature,normal:[NaN,0,0]}};
 assert.equal((await f.invoke('installation_candidates',scope)).candidate_count,5);
 f.map.model_ref={...modelRef,model_revision:2};await assert.rejects(f.invoke('installation_candidates',scope),/installation_mapping_changed/);
});
test('installation tools are blanket-only and native author parameters contain no unsupported constraints',()=>{
 assert.equal(toolCatalog('paint').length,2);assert.equal(toolCatalog('blanket').length,5);
 const tool=toolCatalog('blanket').find(tool=>tool.name.endsWith('_select_installation')),native=nativeToolParameters(tool);
 assert.equal(native.reason.required,true);assert.equal(native.target_instances.type,'array');assert.deepEqual(native.target_instances.items,{type:'string'});assert(!Object.hasOwn(native.reason,'minLength'));
 assert(!Object.values(native).some(value=>value.required===false));
 const operation=nativeToolParameters(toolCatalog('blanket')[0]);
 assert.equal(operation.parameters.additionalProperties,true,'generic operation parameters retain JSON Schema open-object semantics');
});
test('shared frame keeps rotations orthogonal and reverses only the package direction',()=>{
 const frame=automaticInstallationFrame(planes[0],planes,['body'],[],90,false),reverse=automaticInstallationFrame(planes[0],planes,['body'],[],90,true);
 assert(Math.abs(frame.x_axis.reduce((sum,v,i)=>sum+v*frame.y_axis[i],0))<1e-10);assert.equal(Math.hypot(...frame.z_axis),1);
 assert.deepEqual(frame.z_axis.map(value=>-value),reverse.z_axis);
});

const chatCurrent={session_id:'session-1',module:'blanket',project_id:'project-1',engineering_revision:'revision-1',result_id:null,model_ref:modelRef,face_refs:planes};
const chatSelection={...chatCurrent,entity_refs:[planes[0]],view:'3d',local_coordinates:[],annotation:'电机以法兰侧安装，输出轴保持露出',view_transform:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]};delete chatSelection.face_refs;
test('only an explicitly marked, revision-validated blanket selection can request DSH execution',()=>{
 const source={},origin='http://localhost',data={type:'satellite-drawings:chat',intent:'select_installation',request_id:'select-1',selection:chatSelection};
 const seen=new Set(),text=acceptChat({origin,source,data},{origin,source,current:chatCurrent,seen});assert.match(text,/包覆插件/);assert.match(text,/法兰/);assert(!text.includes('assembly_digest'));assert(!text.includes('satellite_blanket_'));
 assert.throws(()=>acceptChat({origin,source,data},{origin,source,current:chatCurrent,seen}),/invalid_message/);
 assert.throws(()=>acceptChat({origin,source,data:{...data,request_id:'select-2',selection:{...chatSelection,module:'paint'}}},{origin,source,current:{...chatCurrent,module:'paint'},seen:new Set()}),/invalid_message_intent/);
});
test('ordinary edits stay drafts; explicit requests use the host dispatcher once and receive its result',async()=>{
 const source={replies:[],postMessage(value){this.replies.push(value);}},origin='http://localhost';let receive,submitted=0;const drafts=[];
 const window={location:{origin},addEventListener(_name,fn){receive=fn;},removeEventListener(){}};
 const stop=attachChat({window,iframe:{contentWindow:source},getCurrent:async()=>chatCurrent,getDraft:()=>'',setDraft:text=>drafts.push(text),dispatchInstallation:async()=>{submitted++;return {ok:true,dispatch:'submitted'};}});
 receive({origin,source,data:{type:'satellite-drawings:chat',request_id:'edit',selection:chatSelection}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(drafts.length,1);assert.equal(submitted,0);
 const request={type:'satellite-drawings:chat',intent:'select_installation',request_id:'mount',selection:chatSelection};receive({origin,source,data:request});receive({origin,source,data:request});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(submitted,1);assert.equal(drafts.length,1);assert(source.replies.some(reply=>reply.dispatch==='submitted'));
 stop();
});


test('DSH submits read-only feature analysis and reads the exact current native catalog',async()=>{
 const f=fixture(),submitted=await f.invoke('coverage_candidates',scope);
 assert.equal(submitted.status,'analysis_submitted');
 const request=JSON.parse(f.calls.find(c=>c.method==='POST').body);
 assert.equal(request.operation,'blanket.analyze_scope');assert.equal(request.expected_revision,'revision-1');
 const catalog=await f.invoke('coverage_candidates',{...scope,scope_run_id:'scope-1'});
 assert.equal(catalog.feature_count,1);assert.equal(catalog.features[0].label,'Axial stage 1');
});

test('DSH can select local exposed features within one STEP occurrence',async()=>{
 const f=fixture(),mounts=await f.invoke('installation_candidates',scope);
 const candidate=mounts.candidates.find(c=>c.entity_id==='bottom');
 const chosen=await f.invoke('select_installation',choose(candidate,{scope_run_id:'scope-1',excluded_features:[f.coverage.features[0].candidate_id]}));
 assert.equal(chosen.excluded_features[0].instance_id,'body');
 const request=JSON.parse(f.calls.find(c=>c.method==='POST').body);
 assert.deepEqual(request.parameters.excluded_features,[f.coverage.features[0].candidate_id]);
 assert.deepEqual(request.parameters.excluded_instances,[]);
});

for(const [name,mutate,args] of [
 ['missing analysis',()=>{},{}],
 ['unfinished analysis',f=>{f.coverageRun.state='running';},{scope_run_id:'scope-1'}],
 ['stale analysis',f=>{f.coverage.revision_id='old';},{scope_run_id:'scope-1'}],
 ['foreign feature',()=>{},{scope_run_id:'scope-1',excluded_features:['scope-'+'d'.repeat(32)]}],
 ['foreign scope',f=>{f.coverage.target_instances=['support'];},{scope_run_id:'scope-1'}]
])test('local feature choice rejects '+name+' without submitting geometry',async()=>{
 const f=fixture(),mounts=await f.invoke('installation_candidates',scope),candidate=mounts.candidates.find(c=>c.entity_id==='bottom');
 mutate(f);await assert.rejects(f.invoke('select_installation',choose(candidate,{excluded_features:[f.coverage.features[0].candidate_id],...args})));
 assert(!f.calls.some(c=>c.method==='POST'));
});

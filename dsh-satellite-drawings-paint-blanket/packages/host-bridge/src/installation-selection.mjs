import {createHash} from 'node:crypto';
import {operationEnvelope} from './operation-envelope.mjs';
import {same,sameModel,canonical} from './selection-context.mjs';
import {automaticInstallationFrame,installationParameters} from './installation-frame.mjs';

const ids={type:'array',items:{type:'string'},minItems:1,maxItems:256,uniqueItems:true};
export const installationCatalog=Object.freeze([
 {name:'satellite_blanket_coverage_candidates',description:'分析整体部件内部可分辨的真实几何特征，用于决定主体、轴、凸台或端子是否包覆。首次调用提交只读分析并返回 run_id；等待 satellite_blanket_run 成功，再以 scope_run_id 调用本工具读取特征。小特征不等于应排除，必须根据用户的包覆与露出要求判断。返回的 candidate_id 只能用于当前模型和范围。将 scope_run_id 和需要露出的特征 candidate_id 传给 satellite_blanket_select_installation 的 excluded_features；需要包覆的特征不要列入排除。',inputSchema:{type:'object',properties:{target_instances:ids,excluded_instances:{...ids,minItems:0},scope_run_id:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:50}},additionalProperties:false}},
 {name:'satellite_blanket_installation_candidates',description:'读取当前会话包覆模型的真实平面候选、部件名称、法向、中心和面积。无目标时先返回可选部件；结合用户对话中的安装侧、开口和露出要求选择候选，不要仅按面积或坐标轴猜。装配接触证据可先用 blanket.detect_installation 运行后提供 contact_run_id。返回 candidate_id 绑定账号、会话、工程修订和对象范围。',
  inputSchema:{type:'object',properties:{target_instances:ids,excluded_instances:{...ids,minItems:0},object_query:{type:'string',maxLength:200},contact_run_id:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:50}},additionalProperties:false}},
 {name:'satellite_blanket_select_installation',description:'选用 installation_candidates 返回的真实 candidate_id，并提交组合预览计算；必须说明符合用户安装侧要求的原因。project_id、expected_revision 和对象范围必须与候选一致，不能编造面引用。返回 run_id 仅表示已提交，必须用 satellite_blanket_run 等待 succeeded 后才能宣布选面完成；旧裁片保留在历史，需要重新展开。此工具不导出或批准制造图纸。',
  inputSchema:{type:'object',properties:{project_id:{type:'string'},expected_revision:{type:'string'},candidate_id:{type:'string'},target_instances:ids,excluded_instances:{...ids,minItems:0},reason:{type:'string',minLength:1,maxLength:1000},excluded_features:{type:'array',items:{type:'string',pattern:'^scope-[a-f0-9]{32}$'},maxItems:256,uniqueItems:true},scope_run_id:{type:'string'}},required:['project_id','expected_revision','candidate_id','target_instances','excluded_instances','reason'],additionalProperties:false}}
]);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
const vector=value=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const equalIds=(a,b)=>same([...a].sort(),[...b].sort());
const label=value=>String(value||'').replace(/(?:_X2_|\\X2\\)([0-9a-f]+)(?:_X0_|\\X0\\)/gi,(_,hex)=>{try{return hex.match(/.{4}/g).map(v=>String.fromCharCode(parseInt(v,16))).join('');}catch{return hex;}});
function requireValue(condition,code){if(!condition)throw Error(code);}
function argumentsFor(request){
 const tool=installationCatalog.find(tool=>tool.name===request.name),args=request.arguments;
 requireValue(tool&&plain(args)&&Object.keys(args).every(key=>Object.hasOwn(tool.inputSchema.properties,key)),'invalid_installation_request');
 for(const key of tool.inputSchema.required||[])requireValue(Object.hasOwn(args,key),'invalid_installation_request');
 for(const key of ['target_instances','excluded_instances'])if(args[key]!==undefined){const list=args[key];requireValue(Array.isArray(list)&&list.length<=256&&list.every(id)&&new Set(list).size===list.length&&(key!=='target_instances'||list.length>0),'invalid_installation_scope');}
 if(args.object_query!==undefined)requireValue(typeof args.object_query==='string'&&args.object_query.length<=200,'invalid_installation_query');
 for(const [key,min,max] of [['offset',0,1000000],['limit',1,50]])if(args[key]!==undefined)requireValue(Number.isInteger(args[key])&&args[key]>=min&&args[key]<=max,'invalid_installation_page');
 if(args.scope_run_id!==undefined)requireValue(id(args.scope_run_id),'invalid_coverage_run');
 if(args.excluded_features!==undefined)requireValue(Array.isArray(args.excluded_features)&&args.excluded_features.length<=256&&new Set(args.excluded_features).size===args.excluded_features.length&&args.excluded_features.every(value=>typeof value==='string'&&/^scope-[a-f0-9]{32}$/.test(value)),'invalid_coverage_features');
 if(args.contact_run_id!==undefined)requireValue(id(args.contact_run_id),'invalid_installation_run');
 if(request.name.endsWith('_select_installation'))requireValue(id(args.project_id)&&id(args.expected_revision)&&typeof args.candidate_id==='string'&&/^mount-[0-9a-f]{32}$/.test(args.candidate_id)&&typeof args.reason==='string'&&args.reason.trim().length>0&&args.reason.length<=1000,'invalid_installation_choice');
 return args;
}
async function modelContext({identity,revision,api}){
 requireValue(identity.module==='blanket'&&id(revision?.id)&&id(revision.model_ref?.project_id)&&id(revision.model_ref?.model_id),'installation_model_required');
 const project=revision.model_ref.project_id,model=await api(`/projects/${project}/models/${revision.model_ref.model_id}`);
 requireValue(sameModel(model.snapshot?.model_ref,revision.model_ref),'installation_model_changed');
 const artifact=model.artifacts?.find(a=>a.relative_storage_path?.endsWith('/mesh-map.json'));
 requireValue(artifact&&id(artifact.id),'installation_mapping_unavailable');
 const map=await api('/artifacts/'+artifact.id);
 requireValue(sameModel(map.model_ref,revision.model_ref)&&Array.isArray(map.faces),'installation_mapping_changed');
 const glb=model.artifacts.find(a=>a.relative_storage_path?.endsWith('/model.glb'));
 requireValue(glb&&map.glb_sha256===glb.sha256,'installation_mapping_changed');
 const rows=[...map.faces,...(map.unrenderable_faces||[])],refs=new Map();
 for(const row of rows){const ref=row.face_ref;if(ref?.entity_kind==='face'&&sameModel(ref,revision.model_ref)&&id(ref.instance_id)&&id(ref.entity_id))refs.set(ref.instance_id+'|'+ref.entity_id,{ref,displayable:map.faces.includes(row)});}
 const objects=(model.snapshot.instances||[]).filter(instance=>[...refs.values()].some(row=>row.ref.instance_id===instance.instance_id)).map(instance=>({instance_id:instance.instance_id,name:label(instance.name)||instance.instance_id,parent_instance_id:instance.parent_instance_id||null,face_count:[...refs.values()].filter(row=>row.ref.instance_id===instance.instance_id).length}));
 return {model,map,refs:[...refs.values()],objects};
}
function scope(args,revision,objects){
 const targets=args.target_instances??revision.parameters?.target_instances??[],excluded=args.excluded_instances??revision.parameters?.excluded_instances??[];
 requireValue(Array.isArray(targets)&&Array.isArray(excluded)&&targets.length<=256&&excluded.length<=256&&new Set(targets).size===targets.length&&new Set(excluded).size===excluded.length,'invalid_installation_scope');
 const known=new Set(objects.map(object=>object.instance_id));
 requireValue([...targets,...excluded].every(value=>id(value)&&known.has(value)),'installation_target_unknown');
 return {targets,excluded,active:targets.filter(value=>!excluded.includes(value))};
}
function candidates(context,data,selection){
 const active=new Set(selection.active),names=new Map(data.objects.map(object=>[object.instance_id,object.name]));
 return data.refs.filter(({ref})=>active.has(ref.instance_id)&&ref.signature?.type==='PLANE'&&vector(ref.signature.normal)&&Math.hypot(...ref.signature.normal)>1e-9&&vector(ref.signature.centroid_mm)&&Number.isFinite(ref.signature.area_mm2)&&ref.signature.area_mm2>0).map(({ref,displayable})=>{
  const key={owner:context.identity.owner_id,session:context.identity.session_id,module:'blanket',revision:context.revision.id,model:context.revision.model_ref,targets:[...selection.targets].sort(),excluded:[...selection.excluded].sort(),face:ref};
  return {candidate_id:'mount-'+createHash('sha256').update(canonical(key)).digest('hex').slice(0,32),instance_id:ref.instance_id,component_name:names.get(ref.instance_id),entity_id:ref.entity_id,area_mm2:ref.signature.area_mm2,centroid_mm:ref.signature.centroid_mm,normal:ref.signature.normal,displayable,face_ref:ref};
 }).sort((a,b)=>b.area_mm2-a.area_mm2||a.candidate_id.localeCompare(b.candidate_id));
}
async function contacts(api,runId,revision,selection){
 if(!runId)return null;
 const run=await api('/runs/'+runId);
 requireValue(run.operation==='blanket.detect_installation'&&run.state==='succeeded','installation_contact_run_not_complete');
 const artifact=run.artifacts?.find(a=>a.role==='installation_detection'&&a.revision_id===revision.id);
 requireValue(artifact&&id(artifact.id),'installation_contact_revision_changed');
 const report=await api('/artifacts/'+artifact.id);
 requireValue(report.revision_id===revision.id&&sameModel(report.model_ref,revision.model_ref)&&equalIds(report.target_instances||[],selection.targets)&&equalIds(report.excluded_instances||[],selection.excluded),'installation_contact_scope_changed');
 return report;
}
async function coverageReport(api,runId,revision,selection){
 requireValue(id(runId),'coverage_analysis_required');
 const run=await api('/runs/'+runId);
 requireValue(run.operation==='blanket.analyze_scope'&&run.state==='succeeded','coverage_analysis_not_complete');
 const artifact=run.artifacts?.find(a=>a.role==='coverage_scope'&&a.revision_id===revision.id);
 requireValue(artifact&&id(artifact.id),'coverage_revision_changed');
 const report=await api('/artifacts/'+artifact.id);
 requireValue(report.revision_id===revision.id&&sameModel(report.model_ref,revision.model_ref)&&equalIds(report.target_instances||[],selection.targets)&&equalIds(report.excluded_instances||[],selection.excluded),'coverage_scope_changed');
 requireValue(Array.isArray(report.features)&&report.features.every(f=>typeof f.candidate_id==='string'&&/^scope-[a-f0-9]{32}$/.test(f.candidate_id)&&selection.active.includes(f.instance_id)&&Array.isArray(f.source_refs)&&f.source_refs.every(r=>sameModel(r,revision.model_ref)&&r.instance_id===f.instance_id)),'coverage_report_invalid');
 return report;
}
export async function installationTool(request,context,submit){
 const args=argumentsFor(request),{identity,revision,api}=context;
 if(request.name.endsWith('_select_installation'))requireValue(args.project_id===revision.model_ref.project_id&&args.expected_revision===revision.id,'installation_revision_changed');
 const data=await modelContext(context),selection=scope(args,revision,data.objects),list=candidates(context,data,selection);
 if(request.name.endsWith('_coverage_candidates')){
  requireValue(selection.active.length>0,'installation_target_required');
  if(!args.scope_run_id){
   const envelope=operationEnvelope(identity,revision,'blanket.analyze_scope',{target_instances:selection.targets,excluded_instances:selection.excluded});
   const result=await api('/projects/'+envelope.project_id+'/operations',{method:'POST',body:JSON.stringify(envelope)});
   return {status:'analysis_submitted',run_id:result.run_id,expected_revision:revision.id,next_step:'等待 satellite_blanket_run 成功，再用 coverage_candidates 和 scope_run_id 读取真实特征，随后选择安装面及露出范围。'};
  }
  const report=await coverageReport(api,args.scope_run_id,revision,selection),offset=args.offset||0,limit=args.limit||25;
  return {...report,current_parameters:structuredClone(revision.parameters||{}),features:report.features.slice(offset,offset+limit),feature_count:report.features.length,next_offset:offset+limit<report.features.length?offset+limit:null,scope_run_id:args.scope_run_id};
 }
 if(request.name.endsWith('_installation_candidates')){
  const query=(args.object_query||'').toLocaleLowerCase(),objects=data.objects.filter(object=>!query||object.name.toLocaleLowerCase().includes(query)),offset=args.offset||0,limit=args.limit||25;
  const report=await contacts(api,args.contact_run_id,revision,selection);
  const matching=list.map(candidate=>{const evidence=report?.candidates?.find(row=>same(row.target_face_ref,candidate.face_ref));return {...candidate,assembly_contact:evidence?{gap_mm:evidence.gap_mm,contact_area_mm2:evidence.contact_area_mm2,support_instances:[...new Set((evidence.support_face_refs||[evidence.support_face_ref]).filter(Boolean).map(ref=>ref.instance_id))]}:null};});
  matching.sort((a,b)=>Number(!!b.assembly_contact)-Number(!!a.assembly_contact)||b.area_mm2-a.area_mm2||a.candidate_id.localeCompare(b.candidate_id));
  return {status:selection.active.length?'candidates':'target_required',project_id:revision.model_ref.project_id,expected_revision:revision.id,model_ref:revision.model_ref,
   target_instances:selection.targets,excluded_instances:selection.excluded,current_parameters:structuredClone(revision.parameters||{}),objects:objects.slice(offset,offset+limit),object_count:objects.length,
   candidates:matching.slice(offset,offset+limit),candidate_count:matching.length,next_offset:offset+limit<Math.max(matching.length,objects.length)?offset+limit:null,
   contact_status:report?.status||'not_checked',contact_operation:selection.active.length?{operation:'blanket.detect_installation',parameters:{target_instances:selection.targets,excluded_instances:selection.excluded,maximum_gap_mm:.1}}:null,
   guidance:'候选面积排序只用于浏览，不代表安装面判断。结合当前用户对话中的安装侧和露出要求选择；必要时先检查装配接触，再把 run_id 传为 contact_run_id。仅有几何平面不证明实际安装关系。选用后会生成组合预览，仍需核对，不会自动导出。'};
 }
 requireValue(selection.active.length>0,'installation_target_required');
 const choice=list.find(candidate=>candidate.candidate_id===args.candidate_id);
 requireValue(choice,'installation_candidate_changed');
 const saved=revision.parameters||{},keepFrame=same(saved.installation_face,choice.face_ref)&&equalIds(saved.target_instances||[],selection.targets)&&equalIds(saved.excluded_instances||[],selection.excluded);
 const frame=keepFrame&&saved.installation_frame||automaticInstallationFrame(choice.face_ref,data.refs.map(row=>row.ref),selection.targets,selection.excluded);
 const parameters=installationParameters(revision,selection.targets,selection.excluded,choice.face_ref,frame);
 const sameScope=equalIds(saved.target_instances||[],selection.targets)&&equalIds(saved.excluded_instances||[],selection.excluded);
 const features=args.excluded_features??(sameScope?saved.excluded_features||[]:[]);
 let selectedFeatures=[];
 if(args.scope_run_id||features.length){
  const report=await coverageReport(api,args.scope_run_id,revision,selection);
  selectedFeatures=features.map(value=>report.features.find(f=>f.candidate_id===value));
  requireValue(selectedFeatures.every(Boolean),'coverage_feature_changed');
 }
 parameters.excluded_features=features;parameters.coverage_reason=args.reason.trim();
 const result=await submit(parameters);
 return {status:'preview_submitted',run_id:result.run_id,project_id:revision.model_ref.project_id,expected_revision:revision.id,candidate_id:choice.candidate_id,selected_face:choice.face_ref,excluded_features:selectedFeatures,reason:args.reason.trim(),manufacturing_approved:false,
  next_step:'调用 satellite_blanket_run 等待 succeeded，再确认工作台高亮和组合预览。需要重新展开裁片；此调用没有导出图纸。'};
}

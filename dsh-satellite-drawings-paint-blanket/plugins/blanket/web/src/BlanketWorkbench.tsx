import {WorkbenchHeader,WorkflowSteps,EmptyWorkbench} from '../../../../packages/workbench-common/src/WorkbenchChrome';
import {ComplexDiagnostics} from '../../../../packages/workbench-common/src/interaction/diagnostics';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Api} from '../../../../packages/workbench-common/src/api';
import {SessionApi,sessionChanged} from '../../../../packages/workbench-common/src/SessionApi';
import {LiveProvider} from '../../../../packages/workbench-common/src/providers';
import {execute} from '../../../../packages/workbench-common/src/interaction/commands';
import {targetContext,blanketSelection,installationFrame} from '../../../../packages/workbench-common/src/interaction/blanket';
import {Viewer3D} from '../../../../packages/workbench-common/src/Viewer3D';
import {same} from '../../../../packages/host-bridge/src/selection-context.mjs';
import {InstallationControls,defaultInstallation} from './InstallationControls';
import {BlanketDrawing} from './BlanketDrawing';
import {automaticInstallationFrame,equipmentScope} from './simpleSelection';
import {selectionContext} from '../../../../packages/workbench-common/src/interaction/selection';
import {requestInstallationChoice} from './dshInstallation';
import {ProjectHistory} from '../../../../packages/workbench-common/src/ProjectHistory';
import './blanket.css';

function selectionError(value:any){
 const message=String(value),known:[string,string][]=[
  ['feature_opening_on_curved_surface_unsupported','当前不支持在曲线特征表面自动开口；请调整排除范围后重试。'],
  ['feature_recognition_requires_external_full_cylinder','当前仅支持识别完整的外圆柱特征；此局部曲面需要人工处理。'],
  ['feature_recognition_requires_external_axisbox','当前仅支持识别与设备坐标轴对齐的方形特征；请调整对象或安装方向。'],
  ['unrecognized_source_geometry','所选设备含尚不能识别的几何特征；已保留原工程，请缩小选择范围。'],
  ['feature_geometry_budget','所选设备超出当前特征识别计算上限；请缩小选择范围。'],
  ['feature_cover_requires_planar_installation_face','特征组合需要平面安装参考面；请从所选设备上重新选择。'],
  ['point_outside_material_or_in_hole','定位标记不能落在孔洞或裁片材料之外；已保留原位置。'],
  ['point_on_material_boundary','定位标记不能落在裁片材料边界上；已保留原位置。'],
  ['ambiguous_tab_mapping','该位置跨越多个搭接区域，无法唯一定位；已保留原位置。'],
  ['opening_crosses_multiple_cover_faces','小件穿过多个罩面；首版仅支持穿过一个平面。请调整包覆范围或罩形。'],
  ['opening_on_cylinder_side_unsupported','小件穿出圆柱侧面；首版圆柱罩只支持顶部开口。请改用方形罩或调整范围。'],
  ['opening_crosses_cover_edge','开口跨越罩形边缘；请减小开口尺寸或调整罩形，使开口完整位于一个平面。'],
  ['piece_limit_exceeded','当前展开超过每层裁片上限，已保留原方案。请调整展开方式或提高每层裁片上限后重新生成。'],
  ['installation_face_must_belong_to_selected_target','安装面必须属于当前包覆对象，且不能是不包小件；请在所选对象上重新选择平面。'],
  ['installation_direction_must_face_selected_object','所选对象没有完全位于安装面的包覆侧。请检查安装面或使用“反向包覆方向”。'],
  ['regular_cover_requires_target_instances','请在三维视图选择至少一个需要包覆的部件。'],
  ['regular_cover_geometry_budget','所选对象超过本轮计算复杂度限制，请在三维视图缩小包覆范围。'],
  ['regular_cover_requires_planar_installation_face','安装面必须是平面，请重新在三维视图选择。'],
  ['regular_cover_requires_valid_solids','所选对象中存在无法生成罩形的实体，请检查模型或缩小选择范围。']
 ];return known.find(([code])=>message.includes(code))?.[1]||message;
}

function volumeMeasurementReason(reason:string){
 const reasons:Record<string,string>={optional_volume_measurement_budget:'所选实体超过附加体积测量的计算上限。',source_solids_not_valid_and_closed:'源实体未通过有效闭合检查。',union_not_valid_closed_solids:'合并后的实体未通过有效闭合检查。',union_volume_consistency_failed:'合并体积未通过一致性检查。',native_union_measurement_failed:'实体并集测量未能完成。'};return reasons[reason]||'无法可靠测量目标净体积。';
}

function readableStatus(status:string){return ({passed:'通过',pass:'通过',failed:'未通过',fail:'未通过',warning:'警告',warn:'警告',needs_review:'待复核',incomplete:'未完成'} as Record<string,string>)[status]||status;}

export function BlanketWorkbench(){
 const [dwgPreview,setDwgPreview]=useState<{url:string;revision:string}|null>(null);
 useEffect(()=>()=>{if(dwgPreview)URL.revokeObjectURL(dwgPreview.url);},[dwgPreview]);
 const [identity,setIdentity]=useState<any>(null),[loaded,setLoaded]=useState<any>(null),[project,setProject]=useState(''),[selected,setSelected]=useState<any[]>([]);
 const [connecting,setConnecting]=useState(true);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[runId,setRunId]=useState(''),[bundle,setBundle]=useState('');
 const [install,setInstall]=useState<any>(null),[included,setIncluded]=useState<any[]>([]),[excluded,setExcluded]=useState<any[]>([]),[dimensions,setDimensions]=useState<number[]>([105,105,105]);
 const [target,setTarget]=useState<any>(null),[pending,setPending]=useState<any>(null),[chat,setChat]=useState('这条搭接换到另一边');
 const [panel,setPanel]=useState('z+'),[uv,setUv]=useState([50,50]),[width,setWidth]=useState(15),[opening,setOpening]=useState(false),[base,setBase]=useState('z+'),[cuts,setCuts]=useState<string[]>([]),[folds,setFolds]=useState<string[]>([]);
 const [note,setNote]=useState('多层裁片待复核'),[notePosition,setNotePosition]=useState([0,0]),[spacing,setSpacing]=useState(20);
 const provider=useRef<LiveProvider|null>(null),assertSession=useRef<(()=>void)|null>(null),epoch=useRef(0);
 const [analysis,setAnalysis]=useState<any>(null),[analysisDeflection,setAnalysisDeflection]=useState(.5);
 const [policy,setPolicy]=useState('feature_composite_v1'),[allowanceFactor,setAllowanceFactor]=useState(1.05);
 const [selectionMode,setSelectionMode]=useState<'target'|'exclude'|'installation'>('target');
 const [targetInstances,setTargetInstances]=useState<string[]>([]),[excludedInstances,setExcludedInstances]=useState<string[]>([]);
 const [isolateTarget,setIsolateTarget]=useState(false),[installationDetection,setInstallationDetection]=useState('尚未自动识别安装面'),[installationAutoConfirmed,setInstallationAutoConfirmed]=useState(false);
 const [pieceLimit,setPieceLimit]=useState(10),[layerCount,setLayerCount]=useState(1),[volumeReference,setVolumeReference]=useState(1.2);
 const [openingShape,setOpeningShape]=useState('rectangle'),[openingPadding,setOpeningPadding]=useState(0),[openingScale,setOpeningScale]=useState(1);
 const [rotation,setRotation]=useState(0),[reverse,setReverse]=useState(false);
 const [rebindSource,setRebindSource]=useState('');
 const [installationRequirement,setInstallationRequirement]=useState(''),[dshWaiting,setDshWaiting]=useState(false),[externalUpdate,setExternalUpdate]=useState<any>(null);
 const syncView=useRef<any>(null),formBaseline=useRef<any>(null);
 const [clearance,setClearance]=useState(1),[sectionCuts,setSectionCuts]=useState('');
 const [frameSetup,setFrameSetup]=useState<any>(defaultInstallation()),[framePreview,setFramePreview]=useState<any>(null),[frameTouched,setFrameTouched]=useState(false);
 const clearanceOptions=()=>({clearance_mm:clearance,section_cuts_mm:sectionCuts.trim()?sectionCuts.split(',').map(v=>v.trim()?Number(v):NaN):[]});
 const [surfaceCuts,setSurfaceCuts]=useState(''),[surfacePlan,setSurfacePlan]=useState('meridian_v1'),[surfaceRotation,setSurfaceRotation]=useState([0,0,0]);
 const surfaceOptions=(editing=false)=>({partition_plan:surfacePlan,...(surfacePlan==='cube_greatcircle_v1'?{rotation_deg:surfaceRotation}:surfaceCuts.trim()?{cuts_u:surfaceCuts.split(',').map(Number)}:editing?{cuts_u:[]}:{}),chart_chord_mm:.02});
 const savedKey=(id:any,p:string,plan?:string)=>'b12-bundle:'+id.owner_id+':'+id.session_id+':blanket:'+p+':'+(plan||'current');
 function adopt(value:any){setDwgPreview(null);setAnalysis(null);setLoaded(value);setSelected([]);setTarget(null);setPending(null);setChat('这条搭接换到另一边');setError('');setIsolateTarget(false);setInstallationDetection(value?.revision.parameters.installation_face?'安装面已载入，可核对高亮或重新选择。':'尚未选择安装面');setInstallationAutoConfirmed(false);setDshWaiting(false);setExternalUpdate(null);
  const params=value?.revision.parameters;setClearance(params?.clearance_options?.clearance_mm||1);setSectionCuts(params?.clearance_options?.section_cuts_mm?.join(',')||'');setPolicy(params?.envelope_policy||'feature_composite_v1');setAllowanceFactor(params?.allowance?.factors?.[0]||1.05);setSurfaceCuts(params?.surface_options?.cuts_u?.join(',')||'');setSurfacePlan(params?.surface_options?.partition_plan||'meridian_v1');setSurfaceRotation(params?.surface_options?.rotation_deg||[0,0,0]);setPanel(value?.blanketResult?.blanket.panels[0]?.key||'z+');setInstall(params?.installation_face||null);setIncluded(params?.included_faces||[]);setExcluded(params?.excluded_faces||[]);
  setTargetInstances(params?.target_instances||[]);setExcludedInstances(params?.excluded_instances||[]);setPieceLimit(params?.piece_limit||10);setLayerCount(params?.layer_count||1);setVolumeReference(params?.volume_ratio_reference||1.2);setOpeningShape(params?.opening_options?.shape||'rectangle');setOpeningPadding(params?.opening_options?.padding_mm||0);setOpeningScale(params?.opening_options?.size_scale||1);setRotation(0);setReverse(false);
  if(params?.installation_face&&params?.installation_frame&&params?.target_instances?.length){try{const all=value.map.faces.map((f:any)=>f.face_ref),base=automaticInstallationFrame(params.installation_face,all,params.target_instances,params.excluded_instances||[]),saved=params.installation_frame,dot=(a:number[],b:number[])=>a.reduce((sum,v,i)=>sum+v*b[i],0),flipped=dot(base.z_axis,saved.z_axis)<0,oriented=automaticInstallationFrame(params.installation_face,all,params.target_instances,params.excluded_instances||[],0,flipped);setReverse(flipped);setRotation(Math.atan2(dot(saved.x_axis,oriented.y_axis),dot(saved.x_axis,oriented.x_axis))*180/Math.PI);}catch{}}
  setFrameSetup(params?.installation_setup||defaultInstallation());setFramePreview(null);setFrameTouched(false);
  setDimensions(value?.blanketResult?.blanket.dimensions_mm||[105,105,105]);setOpening(!!params?.openings?.length);
  const settings=value?.blanketNet?.net.settings;setBase(settings?.base_panel||value?.blanketResult?.blanket.panels[0]?.key||'z+');setCuts(settings?.cut_seam_ids||[]);setFolds(value?.blanketNet?.net.seams.filter((s:any)=>s.kind==='fold').map((s:any)=>s.id)||[]);
 }
 useEffect(()=>{
  const ac=new AbortController(),mine=++epoch.current,expected=new URLSearchParams(location.search).get('session');let timer:ReturnType<typeof setInterval>|undefined,checking=false;
  function invalidate(message:string){if(mine!==epoch.current)return;++epoch.current;ac.abort();clearInterval(timer);provider.current=null;assertSession.current=null;setIdentity(null);adopt(null);setProject('');setBundle('');setRunId('');setNotice('');setBusy(false);setConnecting(false);setError(message);}
  function current(){if(mine!==epoch.current||ac.signal.aborted)throw Error(sessionChanged);if(new URLSearchParams(location.search).get('session')!==expected){invalidate(sessionChanged);throw Error(sessionChanged);}}
  const onLocation=()=>{try{current();}catch{}};window.addEventListener('popstate',onLocation);
  (async()=>{const id=await new Api('blanket',ac.signal).identity();current();if(expected!==null&&expected!==id.session_id){invalidate(sessionChanged);return;}
   const api=new SessionApi('blanket',ac.signal,id,current,invalidate),p=new LiveProvider(api,id);
   timer=setInterval(async()=>{if(checking)return;checking=true;try{await api.checkIdentity();}catch{}finally{checking=false;}},1000);
   const binding=await api.json(`/sessions/${id.session_id}/binding`).catch(e=>{if(String(e).includes('404'))return null;throw e;}),value=binding?await p.load(binding.project_id):null;
   await api.checkIdentity();current();provider.current=p;assertSession.current=current;setIdentity(id);setConnecting(false);if(binding){setProject(binding.project_id);adopt(value);setBundle(localStorage.getItem(savedKey(id,binding.project_id,value?.project.active_plan_id))||'');}
  })().catch(e=>{if(!ac.signal.aborted)invalidate(String(e));});
  return()=>{++epoch.current;ac.abort();clearInterval(timer);provider.current=null;assertSession.current=null;window.removeEventListener('popstate',onLocation);};
 },[]);
 async function action(fn:(p:LiveProvider,commit:(fn:()=>void)=>Promise<void>)=>Promise<void>){const mine=epoch.current,p=provider.current;if(!p)return;
  const current=()=>{if(mine!==epoch.current||provider.current!==p)throw Error(sessionChanged);assertSession.current!();};
  const commit=async(fn:()=>void)=>{await(p.api as SessionApi).checkIdentity();current();fn();};setBusy(true);setError('');
  try{await(p.api as SessionApi).checkIdentity();current();await fn(p,commit);}catch(e){if(mine===epoch.current){
   if(/(^|\s)409(\s|$)/.test(String(e))){try{const latest=await p.load(project);await commit(()=>{adopt(latest);setNotice('工程已更新，已加载最新修订；刚才的操作未自动重放，请核对后重试。');});}catch{setError('工程已更新，请刷新；刚才的操作未自动重放。');}}
   else setError(selectionError(e));
  }}finally{if(mine===epoch.current){setBusy(false);setRunId('');}}
 }
 async function run(p:LiveProvider,op:string,params:any={},revision=loaded.revision){const mine=epoch.current,r=await execute(p.api,p.identity,revision,op,params);if(mine!==epoch.current)throw Error(sessionChanged);setRunId(r.run_id);
  let done:any;for(let i=0;i<1200;i++){done=await p.api.json('/runs/'+r.run_id);if(['succeeded','failed','cancelled'].includes(done.state))break;await new Promise(resolve=>setTimeout(resolve,150));}
  if(mine!==epoch.current)throw Error(sessionChanged);assertSession.current!();if(done.state!=='succeeded')throw Error((done.error?.message||done.state)+' '+JSON.stringify(done.checks||[]));
  if(done.checks.some((c:any)=>c.id==='publication'&&c.observed.current===false))throw Error('版本已改变；结果仅入历史，原有效结果保留');return done;
 }
 async function refresh(p:LiveProvider,commit:any){const v=await p.load(project);await commit(()=>adopt(v));}
 const cover=loaded?.blanketResult?.blanket,n=loaded?.blanketNet,net=n?.net,valid=!!net&&net.revision_id===loaded?.revision.id;
 const frameDirty=frameTouched||policy==='faceted_clearance_v1'&&!same(install,loaded?.revision.parameters.installation_face||null);
 const frameCurrent=framePreview&&framePreview.revision_id===loaded?.revision.id&&same(framePreview.source_ref,install)&&same(framePreview.result.setup,frameSetup);
 const sectionValues=clearanceOptions().section_cuts_mm,sectionRange=frameCurrent?framePreview.result.section_x_open_interval_mm:null;
 const sectionError=sectionValues.length>7||sectionValues.some((x:number,i:number)=>!Number.isFinite(x)||(i>0&&x<=sectionValues[i-1])||(sectionRange&&(x<=sectionRange[0]||x>=sectionRange[1])));
 function changeFrame(setup:any,nextInstall=install){setFrameSetup(setup);setInstall(nextInstall);setFramePreview(null);setFrameTouched(true);setSectionCuts('');setTarget(null);setPending(null);setCuts([]);setFolds([]);setUv([0,0]);setIncluded([]);setExcluded([]);setOpening(false);setNotice('安装坐标已改变：旧分段已清空，旧净片与固定点仅保留在历史。请重新核对范围、设置分段并生成罩形。');}
 async function measureFrame(p:LiveProvider,c:any){
  const x=frameSetup.x_direction,n=install.signature.normal,length=Math.hypot(...x);
  if(!length)throw Error('invalid_installation_x_direction：安装X方向不能为零向量');
  const dot=x.reduce((s:number,v:number,i:number)=>s+v*n[i],0),projected=x.map((v:number,i:number)=>v-dot*n[i]);
  if(Math.hypot(...projected)/length<1e-7)throw Error('installation_x_parallel：安装X方向不能垂直于安装底面');
  if(Math.abs(frameSetup.rotation_deg)>180||frameSetup.offset_mm.some((v:number)=>Math.abs(v)>1e6))throw Error('安装旋转须在±180度内，原点偏移须在±1000000毫米内');
  const r=await run(p,'geometry.analyze',{face_ref:install,installation_setup:frameSetup,deflection_mm:.5,cuts_u:[]});const a=r.artifacts.find((a:any)=>a.role==='complex_analysis');const v=await p.api.json(a.download_url.replace('/api/v1',''));await c(()=>setFramePreview(v));
 }
 const draftDirty=!!cover&&(frameDirty||policy!==loaded.revision.parameters.envelope_policy||policy==='faceted_clearance_v1'&&!same(clearanceOptions(),loaded.revision.parameters.clearance_options)||allowanceFactor!==loaded.revision.parameters.allowance.factors[0]||!same(dimensions,cover.dimensions_mm)||!same(included,loaded.revision.parameters.included_faces)||!same(excluded,loaded.revision.parameters.excluded_faces)||!same(install,loaded.revision.parameters.installation_face||null)||opening!==!!loaded.revision.parameters.openings?.length||policy==='native_surface_v1'&&(surfacePlan!==(loaded.revision.parameters.surface_options?.partition_plan||'meridian_v1')||surfacePlan==='cube_greatcircle_v1'&&!same(surfaceRotation,loaded.revision.parameters.surface_options?.rotation_deg||[0,0,0])||surfacePlan==='meridian_v1'&&surfaceCuts!==(loaded.revision.parameters.surface_options?.cuts_u?.join(',')||'')));
 const topologyDirty=!!net&&(!same(cuts,net.settings.cut_seam_ids||[])||!same(folds,net.seams.filter((s:any)=>s.kind==='fold').map((s:any)=>s.id))||base!==(net.settings.base_panel||cover?.panels[0]?.key||'z+'));
 const selectedSeam=net?.seams.find((s:any)=>s.id===target?.id),selectedPoint=net?.fixed_points.find((p:any)=>p.id===target?.id);
 function pick(kind:string,id:string){if(busy||!netEditable)return;try{const t=targetContext(net,kind,id);setTarget(t);setPending(null);if(kind==='point'){setPanel(t.panel_key);setUv(t.uv_mm);}const keys=kind==='seam'?t.edges!.map((e:any)=>e.panel_key):[t.panel_key];setSelected(net.panels.filter((p:any)=>keys.includes(p.key)).flatMap((p:any)=>p.source_refs));}catch(e){setError(String(e));}}
 function propose(operation:string,parameters:any){if(frameDirty||operation==='blanket.unfold'&&(draftDirty||regularDirty)||!['blanket.edit_shape','blanket.unfold'].includes(operation)&&!netEditable){setError('包覆参数或选择已改变，请重新生成罩形与展开后再编辑。');return;}if(operation==='blanket.unfold'&&pieceLimitExceeded){setError(`每层预计 ${summary.pieces_per_layer} 片，超过上限 ${summary.piece_limit}；请调整上限或方案。`);return;}setPending({operation,parameters,revision:loaded.revision.id,target});setError('');}
 function seamChange(flip=false,kind=selectedSeam?.kind){if(!selectedSeam)throw Error('先明确选择一条接缝');const a=net.edges[selectedSeam.edge_a].panel,b=net.edges[selectedSeam.edge_b].panel,owner=flip?(selectedSeam.overlap_owner_panel===a?b:a):(selectedSeam.overlap_owner_panel||a);propose('blanket.edit_seams',{result_id:n.result_id,seams:[{id:selectedSeam.id,kind,overlap_owner_panel:kind==='join'?owner:null,width_mm:kind==='join'?width:0}]});}
 function pointChange(action:string){if(action!=='add'&&!selectedPoint)throw Error('先明确选择固定点');propose('blanket.edit_fixed_points',{result_id:n.result_id,command:action==='delete'?{action,id:selectedPoint.id}:{action,...(action==='move'?{id:selectedPoint.id}:{}),panel_key:panel,uv_mm:uv}});}
 function shapeChange(){propose('blanket.edit_shape',{result_id:loaded.blanketResult.result_id,baseline_id:cover.baseline.id,...(policy==='installation_box'?{dimensions_mm:dimensions}:policy==='faceted_clearance_v1'?{clearance_options:clearanceOptions()}:{allowance:{mode:'linear_xyz',factors:[allowanceFactor,allowanceFactor,allowanceFactor],anchor:'installation_bottom_center'}}),openings:opening?[{id:'port',panel,loop:{points:[[20,20],[30,20],[30,30],[20,30]],closed:true,orientation:'ccw'}}]:[]});}
 function chatPreview(){try{if(chat==='这条搭接换到另一边')seamChange(true);else if(chat==='固定点移开孔洞')pointChange('move');else if(chat==='这里再放宽'){if(!cover)throw Error('请先生成罩形');shapeChange();}else throw Error('请使用已列出的参数化指令，并明确目标；不执行脚本');}catch(e){setError(String(e));}}
 const faceOptions=loaded?.map.faces.map((f:any)=>f.face_ref)||[];
 const composite=policy==='feature_composite_v1',regular=composite||policy==='regular_box_v1'||policy==='regular_cylinder_v1';
 const simpleFrame=useMemo(()=>{if(!install||!targetInstances.length)return null;try{return automaticInstallationFrame(install,faceOptions,targetInstances,excludedInstances,rotation,reverse);}catch{return null;}},[loaded,install,targetInstances,excludedInstances,rotation,reverse]);
 const regularDirty=regular&&!!cover&&(!same(targetInstances,loaded.revision.parameters.target_instances||[])||!same(excludedInstances,loaded.revision.parameters.excluded_instances||[])||pieceLimit!==(loaded.revision.parameters.piece_limit||10)||layerCount!==(loaded.revision.parameters.layer_count||1)||volumeReference!==(loaded.revision.parameters.volume_ratio_reference||1.2)||!same({shape:openingShape,padding_mm:openingPadding,size_scale:openingScale},loaded.revision.parameters.opening_options||{shape:'rectangle',padding_mm:0,size_scale:1})||!simpleFrame||!['origin','x_axis','y_axis','z_axis'].every(key=>simpleFrame[key as keyof typeof simpleFrame]&&loaded.revision.parameters.installation_frame?.[key]?.every((v:number,i:number)=>Math.abs(v-(simpleFrame as any)[key][i])<1e-6)));
 const visibleTargetInstances=targetInstances.filter(id=>!excludedInstances.includes(id)),isolationActive=isolateTarget&&visibleTargetInstances.length>0;
 const sameCoverageTargets=!!loaded&&same([...targetInstances].sort(),[...(loaded.revision.parameters.target_instances||[])].sort())&&same([...excludedInstances].sort(),[...(loaded.revision.parameters.excluded_instances||[])].sort());
 const currentExcludedFeatures=sameCoverageTargets?loaded.revision.parameters.excluded_features||[]:[];
 const coveragePlan=loaded?.blanketResult?.blanket.feature_composite;
 const exposedFaceStates=useMemo(()=>Object.fromEntries((coveragePlan?.excluded_features||[]).flatMap((f:any)=>(f.source_refs||[]).map((ref:any)=>[ref.instance_id+'|'+ref.entity_id,{state:'exposed'}]))),[coveragePlan]);
 const canAskDsh=identity?.host_mode==='dsh-account'&&window.parent!==window;
 const featureLabel=(label:string)=>label==='Main body'?'主体':label.replace(/^End plate /,'端部方形结构 ').replace(/^Axial stage /,'轴向凸出段 ').replace(/^Radial (\d+) stage (\d+)$/,'径向结构 $1 · 第 $2 段');
 const viewerLoaded=useMemo(()=>loaded?{...loaded,isolationInstances:isolationActive?visibleTargetInstances:[],blanketTarget:target,installationPreview:regular?simpleFrame:null,...(frameDirty?{blanketResult:null,blanketNet:null}:{})}:null,[loaded,isolationActive,visibleTargetInstances.join('|'),target,frameDirty,regular,simpleFrame]);
 function selectModel(refs:any[]){if(busy||!refs.length)return;const ref=refs[0];setTarget(null);setPending(null);setError('');
  if(!regular){setSelected(refs);return;}
  setSelected([]);
  if(selectionMode==='installation'){if(ref.signature.type!=='PLANE'){setError('定位参考面必须是平面；圆柱侧面不能作为定位参考面');return;}setInstall(ref);setInstallationAutoConfirmed(false);setInstallationDetection('已人工选择定位参考面，尚未由装配接触自动确认');setRotation(0);setReverse(false);setNotice(composite?'定位参考面已选定；该平面将作为安装开口，不生成包覆裁片。人工选择仍需核对是否为实际贴装面。':'安装面已选定，蓝色箭头显示包覆方向；底面保持敞开。');return;}
  const id=ref.instance_id;
  setInstallationAutoConfirmed(false);
  setInstallationDetection('包覆对象已改变，请重新自动识别安装面');
  if(selectionMode==='target'){const physicalIds=[...new Set([...loaded.map.faces,...(loaded.map.unrenderable_faces||[])].map((f:any)=>f.face_ref.instance_id))] as string[],scope=equipmentScope(loaded.snapshot,physicalIds,id),ids=scope.instanceIds;setTargetInstances(values=>ids.every(v=>values.includes(v))?values.filter(v=>!ids.includes(v)):[...new Set([...values,...ids])]);setNotice(`${scope.name||'所选对象'} · ${ids.length} 个源部件${scope.grouped?'；已按设备组件整体选择':''}`);}
  else{setExcludedInstances(values=>values.includes(id)?values.filter(v=>v!==id):[...values,id]);setTargetInstances(values=>values.includes(id)?values:[...values,id]);}
 }
 async function generateRegular(p:LiveProvider,c:any){
  if(!simpleFrame)throw Error('请在三维视图选择包覆对象和平面安装面');
  const parameters={schema_version:1,model_ref:loaded.revision.model_ref,target_instances:targetInstances,excluded_instances:excludedInstances,installation_face:install,excluded_features:currentExcludedFeatures,coverage_reason:loaded.revision.parameters.coverage_reason||'',included_faces:[],excluded_faces:[],openings:[],installation_frame:simpleFrame,allowance:{mode:'linear_xyz',factors:[allowanceFactor,allowanceFactor,allowanceFactor],anchor:'installation_bottom_center'},envelope_policy:policy,piece_limit:pieceLimit,layer_count:layerCount,volume_ratio_reference:volumeReference,opening_options:{shape:openingShape,padding_mm:openingPadding,size_scale:openingScale},cut_edges:[],fold_edges:[],unfold_base_panel:null,overlaps:[],fixed_points:[],rule_version:'blanket-v1'};
  await run(p,'blanket.generate',parameters);await refresh(p,c);
 }
 async function requestDshInstallation(p:LiveProvider,c:any){
  if(window.parent===window)throw Error('请从 DSH 会话侧栏打开工作台，再交给 DSH 规划包覆。');
  if(!visibleTargetInstances.length)throw Error('请先在模型中选择需要包覆的设备。');
  const refs=visibleTargetInstances.map(id=>faceOptions.find((ref:any)=>ref.instance_id===id)).filter(Boolean);
  if(refs.length!==visibleTargetInstances.length)throw Error('部分对象没有可用的显示面，请重新选择包覆对象。');
  const previous=loaded.revision,parameters={...previous.parameters,schema_version:1,model_ref:previous.model_ref,target_instances:targetInstances,excluded_instances:excludedInstances,excluded_features:currentExcludedFeatures,
   installation_face:null,installation_frame:null,envelope_policy:policy,allowance:{mode:'linear_xyz',factors:[allowanceFactor,allowanceFactor,allowanceFactor],anchor:'installation_bottom_center'},
   included_faces:included,excluded_faces:excluded,piece_limit:pieceLimit,layer_count:layerCount,volume_ratio_reference:volumeReference,opening_options:{shape:openingShape,padding_mm:openingPadding,size_scale:openingScale},rule_version:'blanket-v1'};
  await p.api.json(`/projects/${project}/revisions`,{method:'POST',body:JSON.stringify({expected_revision:previous.id,model_ref:previous.model_ref,parameters,selection:previous.selection,overrides:previous.overrides})});
  const saved=await p.load(project);await c(()=>adopt(saved));
  const selection=selectionContext(saved,refs,'3d',installationRequirement.trim()||'请根据当前对话规划安装面及包覆、露出范围。整体实体内部也按真实局部特征判断，不能默认小件都不包。');
  const dispatch=await requestInstallationChoice(selection,p.api.signal);
  await c(()=>{setDshWaiting(true);setInstallationDetection('等待 DSH 结合真实几何和对话要求规划包覆范围。');setNotice(dispatch==='submitted'?'已请求 DSH 规划包覆，完成后会同步安装面、露出区域和组合预览。':'包覆规划请求已带入当前聊天，请发送后由 DSH 处理，完成后自动同步。');});
 }
 async function detectInstallation(p:LiveProvider,c:any){
  if(!visibleTargetInstances.length)throw Error('请先选择包覆对象');
  setInstallationDetection('正在按 0.1 mm 最大间隙识别安装面…');
  try{
   const r=await run(p,'blanket.detect_installation',{target_instances:targetInstances,excluded_instances:excludedInstances,maximum_gap_mm:.1});
   const artifact=r.artifacts.find((a:any)=>a.role==='installation_detection');
   if(!artifact)throw Error('自动识别未返回安装面检测结果');
   const result=await p.api.json(artifact.download_url.replace('/api/v1','')),candidate=result.candidates?.[0];
   if(result.status==='unique'&&candidate?.target_face_ref){await c(()=>{setInstall(candidate.target_face_ref);setInstallationAutoConfirmed(true);setRotation(0);setReverse(false);setPending(null);setInstallationDetection(`已识别唯一安装面：间隙 ${Number(candidate.gap_mm).toFixed(3)} mm，接触面积 ${Number(candidate.contact_area_mm2).toFixed(2)} mm²`);setNotice('已采用自动识别安装面；该安装面不生成包覆裁片，请核对青色高亮面。');});return;}
   if(result.status==='ambiguous'){await c(()=>{setInstallationAutoConfirmed(false);setIsolateTarget(true);setSelectionMode('installation');setInstallationDetection(`识别到 ${result.candidates?.length||0} 个安装面候选，结果不唯一；已隔离包覆对象，请直接点选实际贴装面。`);});return;}
   await c(()=>{setInstallationAutoConfirmed(false);setIsolateTarget(true);setSelectionMode('installation');setInstallationDetection('在 0.1 mm 最大间隙内未识别到安装接触面；已隔离包覆对象，请直接点选实际贴装面。');});
  }catch(e){setInstallationDetection('自动识别安装面失败；原定位参考面保持不变。');throw e;}
 }
 const summary=(valid?net?.manufacturing_summary:null)||cover?.manufacturing_summary,regularSummary=cover?.regular_envelope,featureSummary=cover?.feature_composite;
 const pieceLimitExceeded=[cover?.manufacturing_summary,valid?net?.manufacturing_summary:null].some(value=>value?.requirements_unmet?.includes('piece_limit_exceeded'));
 const netEditable=valid&&net?.status!=='failed'&&!net?.preview_only&&!frameDirty&&!regularDirty&&!draftDirty;

 // Only adopt an external revision when the local draft is still unchanged.
 const currentFormToken=JSON.stringify([targetInstances,excludedInstances,install,policy,allowanceFactor,pieceLimit,layerCount,volumeReference,openingShape,openingPadding,openingScale,selected,pending,rotation,reverse,included,excluded,frameSetup,dimensions,cuts,folds,note,notePosition,chat]);
 const scopeDirty=!!loaded&&(!same(targetInstances,loaded.revision.parameters.target_instances||[])||!same(excludedInstances,loaded.revision.parameters.excluded_instances||[])||!same(install,loaded.revision.parameters.installation_face||null)||policy!==(loaded.revision.parameters.envelope_policy||'feature_composite_v1')||allowanceFactor!==(loaded.revision.parameters.allowance?.factors?.[0]||1.05)||pieceLimit!==(loaded.revision.parameters.piece_limit||10)||layerCount!==(loaded.revision.parameters.layer_count||1)||volumeReference!==(loaded.revision.parameters.volume_ratio_reference||1.2)||!same({shape:openingShape,padding_mm:openingPadding,size_scale:openingScale},loaded.revision.parameters.opening_options||{shape:'rectangle',padding_mm:0,size_scale:1}));
 syncView.current={project,revision:loaded?.revision.id,busy,dirty:scopeDirty||draftDirty||regularDirty||topologyDirty||!!pending||selected.length>0||(formBaseline.current?.revision===loaded?.revision.id&&formBaseline.current?.token!==currentFormToken),token:currentFormToken};
 useEffect(()=>{formBaseline.current={revision:loaded?.revision.id,token:currentFormToken};},[loaded?.revision.id]);
 useEffect(()=>{
  const p=provider.current,mine=epoch.current;if(!p||!project||!loaded?.revision.id)return;
  let disposed=false,checking=false;
  const check=async()=>{
   const before=syncView.current;if(disposed||checking||before?.busy)return;checking=true;
   try{
    const binding=await p.api.json(`/sessions/${p.identity.session_id}/binding`),current=await p.api.json(`/projects/${binding.project_id}`),head=current.module_states.blanket;
    if(disposed||epoch.current!==mine||provider.current!==p||!head)return;
    if(binding.project_id===before.project&&head===before.revision)return;
    const mark=()=>setExternalUpdate((old:any)=>old?.project===binding.project_id&&old?.revision===head?old:{project:binding.project_id,revision:head});
    if(before.dirty||binding.project_id!==before.project){mark();return;}
    const latest=await p.load(binding.project_id),now=syncView.current;
    if(disposed||epoch.current!==mine||provider.current!==p)return;
    if(now.busy||now.dirty||now.token!==before.token||now.revision!==before.revision){mark();return;}
    await(p.api as SessionApi).checkIdentity();if(disposed||epoch.current!==mine)return;
    const final=syncView.current;if(final.busy||final.dirty||final.token!==before.token||final.revision!==before.revision){mark();return;}
    adopt(latest);setNotice(latest?.revision.parameters.installation_face?'安装面与组合预览已同步，请核对三维视图中的青色安装面。':'工程已同步到最新版本。');
   }catch{/* Identity failures are handled by SessionApi; transient errors retry later. */}
   finally{checking=false;}
  };
  const timer=setInterval(()=>{void check();},2000);
  return()=>{disposed=true;clearInterval(timer);};
 },[identity?.session_id,project,loaded?.revision.id]);

 async function movePoint(id:string,panelKey:string,uvMm:number[]){
  if(busy||!netEditable||pending||topologyDirty){setError('请先完成当前修改，再拖动定位标记。');return false;}
  let saved=false;await action(async(p,c)=>{await run(p,'blanket.edit_fixed_points',{result_id:n.result_id,command:{action:'move',id,panel_key:panelKey,uv_mm:uvMm}});await refresh(p,c);await c(()=>setNotice('定位标记位置已保存；可撤销。'));saved=true;});return saved;
 }

 async function exportWithPreview(p:LiveProvider,c:any){
  setDwgPreview(null);
  const r=await run(p,'drawing.export',{result_id:n.result_id,draft:true,preview:true});
  const a=r.artifacts.find((a:any)=>a.role==='draft_dwg');
  if(!a)throw Error('导出未返回 DWG 文件');
  const blob=await(await p.api.request(a.download_url.replace('/api/v1',''))).blob();
  const preview=r.artifacts.find((artifact:any)=>artifact.role==='drawing_preview'&&artifact.revision_id===a.revision_id);
  const image=preview?await(await p.api.request(preview.download_url.replace('/api/v1',''))).blob():null;
  await c(()=>{
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`blanket-${a.revision_id}-DRAFT.dwg`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   if(image)setDwgPreview({url:URL.createObjectURL(image),revision:a.revision_id});
   setNotice(image?'DWG 已下载，已在 OpenCADStudio 中重开并生成预览。':'DWG 已下载，软件预览暂不可用，可下载后打开。');
  });
 }

 async function openSavedProject(p:LiveProvider,c:any,id:string){
  const previousProject=project;
  const saved=await p.api.json('/projects/'+id),head=saved.module_states.blanket||'empty';
  await p.bind(id,head);
  let value;
  try{value=await p.load(id);}
  catch(error){
   if(previousProject&&previousProject!==id){const previous=await p.api.json('/projects/'+previousProject);await p.bind(previousProject,previous.module_states.blanket||'empty');}
   throw error;
  }
  await c(()=>{setProject(id);adopt(value);setBundle(localStorage.getItem(savedKey(identity,id,value?.project.active_plan_id))||'');setRunId('');setNotice('已打开历史工程，使用已保存的模型，无需重新导入。');});
 }
 async function createComponentPlan(p:LiveProvider,c:any,name:string){
  await p.api.json('/projects/'+project+'/plans',{method:'POST',body:JSON.stringify({name,expected_revision:loaded.revision.id})});
  const value=await p.load(project);
  await c(()=>{adopt(value);setBundle('');setRunId('');setNotice('已新建部件方案，沿用当前模型。原方案保留，可随时切回。');});
 }
 async function activateComponentPlan(p:LiveProvider,c:any,id:string){
  await p.api.json('/projects/'+project+'/plans/'+id+'/activate',{method:'POST',body:JSON.stringify({expected_revision:loaded.revision.id})});
  const value=await p.load(project);
  await c(()=>{adopt(value);setBundle('');setRunId('');setNotice('已切换部件方案，模型、参数与图纸已恢复。');});
 }

 return <main className="paint-workbench blanket-workbench">
 <WorkbenchHeader title="多层包覆图纸" description="选择设备，预览包覆外形，再展开成可检查的裁片。" connected={!!identity} busy={busy} connecting={connecting}/>
 <WorkflowSteps steps={['导入模型','选择与预览','展开裁片','检查与导出']} active={!loaded?0:valid?3:cover?2:1}/>
 {connecting&&<p role="status" aria-live="polite">正在连接工程服务，请稍候…</p>}{busy&&<p role="status" aria-live="polite">正在计算或导入模型，请稍候。大型 STEP 可能需要数分钟。</p>}{error&&<div role="alert">{error}。保留上次有效工程。</div>}{notice&&<p role="status">{notice}</p>}
 <nav className="workbench-toolbar" aria-label="工程操作"><button className={!project?'primary':undefined} disabled={busy||!identity} onClick={()=>action(async(p,c)=>{const id=await p.create();await c(()=>{setProject(id);adopt(null);setBundle('');});})}>新建工程</button>
 <label className="upload-control">导入 STEP<input aria-label="导入 STEP" type="file" accept=".step,.stp" disabled={busy||!project} onChange={e=>{const file=e.target.files?.[0];if(file)action(async(p,c)=>{const v=await p.upload(project,file,loaded?.revision.id||'empty');await c(()=>adopt(v));});e.target.value='';}}/></label>
 <button disabled={busy||!project} onClick={()=>action(async(p,c)=>refresh(p,c))}>打开或刷新工程</button><button disabled={busy||!loaded} onClick={()=>adopt(null)}>关闭工程</button><span className="technical-id" data-testid="project">{project}</span><span className="toolbar-hint">{loaded?'STEP 模型已载入':project?'工程已创建，可以导入模型':'先新建工程，再导入 STEP 模型'}</span>{runId&&<button onClick={()=>action(async p=>{await p.api.json(`/runs/${runId}/cancel`,{method:'POST'});})}>取消任务</button>}</nav>
 <ProjectHistory provider={provider.current} project={project} revision={loaded?.revision.id||null} busy={busy} dirty={!!syncView.current?.dirty} onOpen={id=>action((p,c)=>openSavedProject(p,c,id))} onCreate={name=>action((p,c)=>createComponentPlan(p,c,name))} onActivate={id=>action((p,c)=>activateComponentPlan(p,c,id))}/>
 {!loaded&&<EmptyWorkbench project={project} kind="blanket"/>}
 {externalUpdate&&<div className="external-update" role="status"><p>检测到聊天中的工程更新。你当前的修改已保留，加载后可查看最新选面与预览。</p><button disabled={busy} onClick={()=>action(async(p,c)=>{const latest=await p.load(externalUpdate.project);await c(()=>{setProject(externalUpdate.project);adopt(latest);setNotice('已加载最新工程，请核对安装面与组合预览。');});})}>加载聊天更新</button></div>}
 {loaded?.map.unrenderable_faces?.length>0&&<p role="status" data-testid="unrenderable-face-notice">原模型有 {loaded.map.unrenderable_faces.length} 个面未纳入显示（无网格或显示质量检查未通过），原始几何已保留。请从可见面中选择。</p>}

 {loaded&&<><span className="technical-id" data-testid="revision">{loaded.revision.id}</span><nav className="mobile-panel-nav" aria-label="工作区域"><a href="#blanket-model">三维模型</a><a href="#blanket-parameters">参数设置</a><a href="#blanket-drawing">二维图纸</a><a href="#blanket-output">导出</a></nav><div className="layout"><aside id="blanket-parameters"><details className="control-group" open={!cover}><summary>01 · 选择包覆部件</summary>
 <button type="button" aria-pressed={selectionMode==='target'} disabled={busy} onClick={()=>{setSelectionMode('target');setSelected([]);if(!regular)setPolicy('feature_composite_v1');}}>选择包覆部件</button>
 <p>点击需要包覆的部件，再交给 DSH 判断安装面与露出范围。再次点击部件可取消；拖动旋转，滚轮缩放。</p>
 <p className="selection-summary" data-testid="selection-count">包覆对象 {targetInstances.filter(id=>!excludedInstances.includes(id)).length} 个部件{excludedInstances.length>0?' · 整件露出 '+excludedInstances.length+' 个':''}</p>
 <p data-testid="installation-face">{install?'安装面已确定（青色，不包覆）':dshWaiting?'等待 DSH 规划':'选好部件后，由 DSH 确定安装面和露出范围'}</p>
 <div className="selection-legend"><span>绿色：包覆</span><span>紫色：露出</span><span>青色：不包安装面</span></div>
 {coveragePlan&&<section className="coverage-plan" aria-label="当前包覆方案"><h3>当前包覆方案</h3>{coveragePlan.coverage_reason&&<p>{coveragePlan.coverage_reason}</p>}<p><strong>需要包覆：</strong>{coveragePlan.features.map((f:any)=>featureLabel(f.label)).join('、')}</p><p><strong>保持露出：</strong>安装面{coveragePlan.excluded_features?.length?'、'+coveragePlan.excluded_features.map((f:any)=>featureLabel(f.label)).join('、'):'；其余结构按当前方案包覆'}</p><p>如需修改，在 DSH 对话中描述要露出或重新包覆的结构。</p></section>}
 <button disabled={busy||!visibleTargetInstances.length} aria-pressed={isolationActive} onClick={()=>setIsolateTarget(v=>!v)}>{isolationActive?'恢复整星显示':'仅显示包覆对象'}</button>
 <p role="status" data-testid="isolation-status">{isolationActive?`已隐藏非包覆对象，仅显示 ${visibleTargetInstances.length} 个目标部件；世界姿态未改变。`:'当前显示整星装配。'}</p>
 <details><summary>选面要求（可选）</summary><label>安装侧与露出要求<textarea aria-label="选面要求" maxLength={1200} value={installationRequirement} disabled={busy} placeholder="例如：以方形法兰为安装侧，输出轴保持露出。也可以直接在 DSH 聊天中描述。" onChange={e=>setInstallationRequirement(e.target.value)}/></label></details>
 <button className="primary" disabled={busy||!canAskDsh||!visibleTargetInstances.length||!regular||!!pending} onClick={()=>action(requestDshInstallation)}>交给 DSH 规划包覆</button>
 <p>{canAskDsh?'DSH 会规划安装面和局部露出范围。需要调整时，直接在 DSH 对话中说明。':'从 DSH 会话侧栏打开后可发起自动规划；当前预览可查看已保存的方案。'}</p>
 <details className="manual-selection" onToggle={e=>{if(!e.currentTarget.open)setSelectionMode('target');}}><summary>人工调整（可选）</summary><p>整件排除仅适用于独立部件；整体实体内部的局部范围由 DSH 按几何特征处理。</p><div className="selection-modes" role="group" aria-label="人工选择模式">{[['exclude','人工排除整件'],['installation','人工指定安装面']].map(([key,label])=><button key={key} aria-pressed={selectionMode===key} disabled={busy} onClick={()=>{setSelectionMode(key as any);setSelected([]);}}>{label}</button>)}</div><button disabled={busy||!visibleTargetInstances.length} onClick={()=>action(detectInstallation)}>按装配接触识别安装面</button></details>
 <p role="status" data-testid="installation-detection-status">{installationDetection}</p>
 <button disabled={busy} onClick={()=>{setTargetInstances([]);setExcludedInstances([]);setInstall(null);setSelected([]);setRotation(0);setReverse(false);setPending(null);setIsolateTarget(false);setInstallationDetection('尚未自动识别安装面');setInstallationAutoConfirmed(false);}}>清除三维选择</button>
 </details><details className="control-group" open={!!visibleTargetInstances.length}><summary>02 · 特征组合预览</summary><p>根据所选设备生成组合外表面，内部接触面不出料。</p>{!composite&&<button disabled={busy} onClick={()=>{setPolicy('feature_composite_v1');setPending(null);}}>使用特征组合方案</button>}
 <label>尺寸放量系数<input aria-label="尺寸放量系数" type="number" min="1" max="2" step=".005" value={allowanceFactor} disabled={busy} onChange={e=>setAllowanceFactor(Number(e.target.value))}/></label><p>{composite?'默认特征尺寸放量 5%；安装面不出料，搭接另计。':'默认长宽高增加 5%；安装底部固定、底面敞开，搭接另计。'}</p>
 {install&&<details className="installation-direction-settings"><summary>高级设置</summary><fieldset><legend>安装方向</legend><button aria-pressed={reverse} disabled={busy} onClick={()=>setReverse(v=>!v)}>反向包覆方向</button><label>平面内旋转 度<input aria-label="平面内旋转 度" type="number" min="-180" max="180" value={rotation} disabled={busy} onChange={e=>setRotation(Number(e.target.value))}/></label><p>红 / 绿 / 蓝箭头：安装 X / Y / 包覆方向。</p><details><summary>高级坐标数值</summary>{simpleFrame&&<p>原点 mm：{simpleFrame.origin.map((v:number)=>v.toFixed(2)).join(', ')}<br/>包覆方向：{simpleFrame.z_axis.map((v:number)=>v.toFixed(3)).join(', ')}</p>}</details></fieldset></details>}
 <details><summary>开口与数量设置</summary><label>开口形状<select aria-label="开口形状" value={openingShape} disabled={busy} onChange={e=>setOpeningShape(e.target.value)}><option value="rectangle">矩形</option><option value="circle">圆形</option></select></label><label>开口尺寸倍率<input aria-label="开口尺寸倍率" type="number" min="1" max="5" step=".05" value={openingScale} disabled={busy} onChange={e=>setOpeningScale(Number(e.target.value))}/></label><label>开口边缘余量 mm<input aria-label="开口边缘余量 mm" type="number" min="0" step=".5" value={openingPadding} disabled={busy} onChange={e=>setOpeningPadding(Number(e.target.value))}/></label><p>需要露出的结构保持可见；开口以组合外表面的实际几何检查为准。</p><label>每层裁片上限<input aria-label="每层裁片上限" type="number" min="1" max="100" value={pieceLimit} disabled={busy} onChange={e=>setPieceLimit(Number(e.target.value))}/></label><label>层数<input aria-label="层数" type="number" min="1" max="100" value={layerCount} disabled={busy} onChange={e=>setLayerCount(Number(e.target.value))}/></label><label>放量体积比参考<input aria-label="放量体积比参考" type="number" min="1" step=".05" value={volumeReference} disabled={busy} onChange={e=>setVolumeReference(Number(e.target.value))}/></label><p>放量体积比 = 放量后罩体积 ÷ 未放量同类规则罩体积；超出参考值时提示，允许继续。裁片按每层独立制作数量检查。</p></details>
 <button className="primary" disabled={busy||!regular||!install||!targetInstances.some(id=>!excludedInstances.includes(id))||!simpleFrame} onClick={()=>action(generateRegular)}>生成组合预览</button>
 <details className="legacy-controls"><summary>旧工程罩形与高级参数</summary><label>旧工程规则罩形<select aria-label="旧工程规则罩形" value={policy} disabled={busy} onChange={e=>{setPolicy(e.target.value);setPending(null);}}><option value="feature_composite_v1">特征组合</option><option value="regular_box_v1">整个设备方形罩（旧方案）</option><option value="regular_cylinder_v1">整个设备圆柱罩（旧方案）</option></select></label><label>外形策略<select aria-label="外形策略" value={policy} disabled={busy} onChange={e=>{setPolicy(e.target.value);setPending(null);setFramePreview(null);}}><option value="feature_composite_v1">特征组合（当前方案）</option><option value="installation_box">规则方盒</option><option value="native_surface_v1">所选曲面裁片候选</option><option value="orthogonal_sections_v1">台阶与凹形分层外轮廓</option><option value="faceted_clearance_v1">完整设备正间隙多面罩形</option></select></label><label>放量系数<input aria-label="放量系数" type="number" min="1" max="2" step=".005" value={allowanceFactor} disabled={busy||policy==='faceted_clearance_v1'} onChange={e=>setAllowanceFactor(Number(e.target.value))}/></label>
 {policy==='faceted_clearance_v1'&&<><label>候选间隙 mm<input aria-label="候选间隙 mm" type="number" min=".01" max="10" step=".1" value={clearance} disabled={busy} onChange={e=>setClearance(Number(e.target.value))}/></label><label>安装坐标 X 分段位置 mm<input aria-label="安装坐标 X 分段位置 mm" placeholder="逗号分隔，可留空" value={sectionCuts} disabled={busy} onChange={e=>{setSectionCuts(e.target.value);setPending(null);}}/></label><p>包覆完整设备，保留突出部位；分段用于缩小多面罩形的多余空间。几何候选不代表间隙或开口已获工艺批准。</p></>}
 <p>高级逐面操作也使用三维点选，不显示部件或面编号列表。</p><button disabled={busy||selected.length!==1} onClick={()=>{if(selected[0]?.signature.type!=='PLANE'){setError('安装面必须为平面');return;}if(policy==='faceted_clearance_v1')changeFrame(defaultInstallation(),selected[0]);else setInstall(selected[0]);}}>设为安装底面</button>
 {policy==='faceted_clearance_v1'&&install&&<InstallationControls setup={frameSetup} install={install} faces={faceOptions} busy={busy} change={changeFrame} measure={()=>action(measureFrame)} preview={frameCurrent?framePreview.result:null} sectionError={sectionError}/>}
 <button disabled={busy||!selected.length} onClick={()=>{setIncluded([...included.filter(r=>!selected.some(s=>same(s,r))),...selected]);setExcluded(excluded.filter(r=>!selected.some(s=>same(s,r))));setPending(null);}}>加入包覆面</button>
 <button disabled={busy||!selected.length} onClick={()=>{setExcluded([...excluded.filter(r=>!selected.some(s=>same(s,r))),...selected]);setIncluded(included.filter(r=>!selected.some(s=>same(s,r))));setPending(null);}}>设为整面开口</button>
 <p data-testid="coverage-selection">包覆 {included.length||'全部外形'} · 整面开口 {excluded.length}</p><button disabled={busy} onClick={()=>{setIncluded([]);setExcluded([]);setPending(null);}}>重置包覆范围</button>
 <button disabled={busy||!install||policy==='native_surface_v1'||policy==='faceted_clearance_v1'&&(!frameCurrent||sectionError||included.length>0||excluded.length>0)} onClick={()=>action(async(p,c)=>{const parameters={schema_version:1,model_ref:loaded.revision.model_ref,target_instances:[install.instance_id],installation_face:install,included_faces:included,excluded_faces:excluded,openings:[],installation_frame:policy==='faceted_clearance_v1'?framePreview.result.frame:installationFrame(install,faceOptions),allowance:{mode:'linear_xyz',factors:policy==='faceted_clearance_v1'?[1,1,1]:[allowanceFactor,allowanceFactor,allowanceFactor],anchor:'installation_bottom_center'},...(policy==='faceted_clearance_v1'?{clearance_options:clearanceOptions(),installation_setup:frameSetup}:{}),envelope_policy:policy,cut_edges:[],fold_edges:[],unfold_base_panel:null,overlaps:[],fixed_points:[],rule_version:'blanket-v1'};await run(p,'blanket.generate',parameters);await refresh(p,c);})}>生成罩形</button>
 <label>曲面分片方案<select aria-label="曲面分片方案" value={surfacePlan} disabled={busy} onChange={e=>setSurfacePlan(e.target.value)}><option value="meridian_v1">经线分片</option><option value="cube_greatcircle_v1">球面立方体大圆分片</option></select></label>
 {surfacePlan==='cube_greatcircle_v1'&&<>{surfaceRotation.map((v,i)=><label key={i}>分片旋转 {'XYZ'[i]} 度<input aria-label={`分片旋转 ${'XYZ'[i]} 度`} type="number" min="-180" max="180" value={v} disabled={busy} onChange={e=>setSurfaceRotation(surfaceRotation.map((q,j)=>j===i?Number(e.target.value):q))}/></label>)}<p>大圆分片避免极点奇异；每片显示全域畸变上界。此上界不代表材料允许应变。放不下 15 mm 搭接时需调整旋转或分片。</p></>}
 <button disabled={busy||selected.length!==1} onClick={()=>action(async(p,c)=>{const parameters={schema_version:1,model_ref:loaded.revision.model_ref,target_instances:[selected[0].instance_id],included_faces:selected,excluded_faces:[],openings:[],installation_frame:{origin:[0,0,0],x_axis:[1,0,0],y_axis:[0,1,0],z_axis:[0,0,1],units:'mm',handedness:'right'},allowance:{mode:'linear_xyz',factors:[1,1,1],anchor:'installation_bottom_center'},envelope_policy:'native_surface_v1',surface_options:surfaceOptions(),cut_edges:[],fold_edges:[],unfold_base_panel:null,overlaps:[],fixed_points:[],rule_version:'blanket-v1'};await run(p,'blanket.generate',parameters);await refresh(p,c);})}>生成所选曲面裁片候选</button>
 <button disabled={busy||!cover||policy!=='native_surface_v1'} onClick={()=>propose('blanket.edit_shape',{result_id:loaded.blanketResult.result_id,baseline_id:cover.baseline.id,surface_options:surfaceOptions(true)})}>预览曲面切缝修改</button>
 <h2>罩形参数</h2>{dimensions.map((d,i)=><label key={i}>尺寸 {'XYZ'[i]} mm<input aria-label={`尺寸 ${'XYZ'[i]} mm`} type="number" value={d} disabled={busy||policy!=='installation_box'} onChange={e=>{setDimensions(dimensions.map((v,j)=>i===j?Number(e.target.value):v));setPending(null);}}/></label>)}

 <label><input aria-label="局部开口" type="checkbox" checked={opening} disabled={busy||policy==='native_surface_v1'} onChange={e=>{setOpening(e.target.checked);setPending(null);}}/>选中裁片开口 UV 20～30 mm</label><button disabled={busy||!cover||policy==='native_surface_v1'} onClick={shapeChange}>预览尺寸与开口修改</button>
 <p>尺寸修改后旧展开失效，请重新展开。若固定点因裁切或换侧失效，先移动或删除定位点再重试。</p></details></details></aside>
 <section className="views"><div className="view-card" id="blanket-model" data-testid="blanket-3d" data-installation-face={install?.entity_id||''} data-installation-instance={install?.instance_id||''} data-revision={cover?.revision_id||loaded.revision.id} data-edge-count={target?.edges?.length||0}><h2>三维选择与组合预览</h2><Viewer3D loaded={viewerLoaded} selected={selected} selectedInstances={regular?targetInstances:[]} excludedInstances={regular?excludedInstances:[]} installationFace={install} faceStates={exposedFaceStates} onSelect={selectModel} onError={setError}/></div>
 <div className="view-card" id="blanket-drawing"><h2>二维裁片 · mm</h2>{valid&&!frameDirty?<BlanketDrawing net={net} target={target} onTarget={pick} disabled={busy||!netEditable||!!pending||topologyDirty} onPointMove={movePoint}/>:<p data-testid="net-stale">尚未展开或旧净片已过期</p>}</div>
 {dwgPreview&&netEditable&&!topologyDirty&&dwgPreview.revision===loaded.revision.id&&<figure className="view-card" data-testid="dwg-preview"><figcaption>DWG 软件预览 · OpenCADStudio</figcaption><img src={dwgPreview.url} alt="OpenCADStudio 重开当前 DWG 的图纸预览" style={{width:'100%',height:'auto',display:'block',marginTop:12}}/></figure>}
 {cover&&<div className="cover-summary">{featureSummary&&<><p data-testid="feature-summary">识别 {featureSummary.primitive_count} 个组合特征 · 制造外表面 {featureSummary.manufacturing_panel_count} 片</p><p>特征数量不等于独立料片数量；最终数量以展开裁片为准。</p><p role="status">{featureSummary.installation_opening===true?'安装面已作为开口从制造外皮中排除；底盖仅用于闭合评估，不展开、不出料。':'此结果尚未确认安装面开口，请重新生成后再出料。'}</p><p role="status">平面区域已自动合片；圆柱端部与平台根部采用分瓣舌片草案。舌片褶皱、切口覆盖和材料厚度仍需样片验证。</p><p>内部接触面不出料 · 未包覆源体积 {Number(featureSummary.uncovered_source_volume_mm3||0).toFixed(3)} mm³</p></>}{regularSummary&&<><p data-testid="actual-dimensions">放量后实际尺寸：{(regularSummary.dimensions_mm||cover.dimensions_mm).map((v:number)=>v.toFixed(2)).join(' × ')} mm{regularSummary.diameter_mm?`（直径 ${regularSummary.diameter_mm.toFixed(2)} mm）`:''}</p>{typeof regularSummary.volume_ratio==='number'&&<p data-testid="volume-reference">放量体积比 {regularSummary.volume_ratio.toFixed(3)} / 参考 {regularSummary.volume_ratio_reference} {regularSummary.volume_reference_exceeded?'· 超过参考值，可继续采用当前常规罩形':''}</p>}<p>口径：放量后罩体积 ÷ 未放量同类规则罩体积。</p><p data-testid="target-volume-ratio">罩体 / 目标净体积比：{typeof regularSummary.envelope_to_target_volume_ratio==='number'?regularSummary.envelope_to_target_volume_ratio.toFixed(3):'无法可靠计算'}（参考；空腔、间隙会影响，不作为贴合合格判定）</p>{regularSummary.target_volume_measurement?.status&&<details><summary>目标体积测量说明</summary><p>按选中实体布尔并集测量，排除件不计，重叠只计一次，空腔不计。{regularSummary.target_volume_measurement.status==='measured'?'已完成测量。':regularSummary.target_volume_measurement.status==='unavailable'?volumeMeasurementReason(regularSummary.target_volume_measurement.reason):''}</p></details>}<p>自动开口 {regularSummary.openings?.length||0} 处</p></>}{summary&&<><p data-testid="piece-count">每层 {summary.pieces_per_layer} 片 / 上限 {summary.piece_limit} · {summary.layer_count} 层 · 总制作数量 {summary.total_pieces} 片</p>{pieceLimitExceeded?<p role="status">每层预计 {summary.pieces_per_layer} 片，超过上限 {summary.piece_limit}；请调整上限或方案。当前方案保留可查看。</p>:summary.limit_reached&&<p role="status">已达到每层裁片上限，保留当前方案。</p>}</>}<details><summary>几何检查详情</summary><p data-testid="baseline">基准体积 {cover.baseline.volume_mm3} mm³</p>{cover.checks.map((check:any)=><p key={check.id} data-testid={`check-${check.id}`}>{check.status} · {check.reason||check.id}</p>)}</details></div>}</section>
 <aside id="blanket-output"><h2>展开与输出</h2><button className="primary" disabled={busy||frameDirty||regularDirty||draftDirty||pieceLimitExceeded||!cover||!!pending} onClick={()=>action(async(p,c)=>{await run(p,'blanket.unfold',{result_id:n?.result_id||loaded.blanketResult.result_id,settings:composite?{}:{base_panel:base}});await refresh(p,c);})}>展开裁片</button><details><summary>高级展开方式</summary><label>展开基面<select aria-label="展开基面" value={base} disabled={busy} onChange={e=>{setBase(e.target.value);setPending(null);}}>{(net?.panels||cover?.panels||[]).map((p:any)=><option key={p.key||p.side}>{p.key||p.side}</option>)}</select></label>
 <button disabled={busy||frameDirty||regularDirty||draftDirty||pieceLimitExceeded||!cover} onClick={()=>propose('blanket.unfold',{result_id:n?.result_id||loaded.blanketResult.result_id,settings:{...(net?.settings||{}),connection_plan:'connected_15mm_v1'}})}>预览连接展开（15 mm 搭接）</button>
 <button disabled={busy||frameDirty||regularDirty||draftDirty||pieceLimitExceeded||!cover} onClick={()=>propose('blanket.unfold',{result_id:n?.result_id||loaded.blanketResult.result_id,settings:{base_panel:base,separate_panels:true}})}>预览独立裁片</button><button disabled={busy||frameDirty||regularDirty||draftDirty||pieceLimitExceeded||!cover} onClick={()=>propose('blanket.unfold',{result_id:n?.result_id||loaded.blanketResult.result_id,settings:net?{...net.settings,base_panel:base,fold_seam_ids:folds.filter(id=>!cuts.includes(id)),cut_seam_ids:cuts}:{base_panel:base}})}>预览真实展开</button>
 </details><details><summary>搭接、固定点与图纸编辑</summary> <label>编辑裁片<select aria-label="编辑裁片" value={panel} disabled={busy||!netEditable} onChange={e=>{setPanel(e.target.value);setPending(null);}}>{(net?.panels||cover?.panels||[{side:'z+'}]).map((p:any)=><option key={p.key||p.side}>{p.key||p.side}</option>)}</select></label>{net?.seams.map((s:any,i:number)=><div className="seam-row" key={s.id}><button disabled={busy||!netEditable} onClick={()=>pick('seam',s.id)}>接缝 {i+1} · {s.kind}</button><label><input type="checkbox" aria-label={`裁切 ${s.id}`} checked={cuts.includes(s.id)} disabled={busy||!netEditable} onChange={e=>{setCuts(e.target.checked?[...cuts,s.id]:cuts.filter(x=>x!==s.id));setPending(null);}}/>裁切</label><label><input type="checkbox" aria-label={`折叠 ${s.id}`} checked={folds.includes(s.id)} disabled={busy||!netEditable||cuts.includes(s.id)} onChange={e=>{setFolds(e.target.checked?[...folds,s.id]:folds.filter(x=>x!==s.id));setPending(null);}}/>保留折叠</label></div>)}
 {net?.panels.some((p:any)=>p.surface_mapping?.kind==='SPHERE')&&<p>球面搭接按实体测地宽度生成；平面宽度随纬度变化。材料形变仍待复核。</p>}<p data-testid="target-context">{target?`已选择${target.kind==='seam'?'接缝':'固定点'}`:'请在二维图选择接缝或固定点'}</p><label>搭接宽度 mm<input aria-label="搭接宽度 mm" type="number" value={width} disabled={busy||!netEditable} onChange={e=>{setWidth(Number(e.target.value));setPending(null);}}/></label><button disabled={busy||!netEditable||!selectedSeam||selectedSeam.kind!=='join'} onClick={()=>seamChange(true)}>预览搭接换侧</button><button disabled={busy||!netEditable||!selectedSeam} onClick={()=>seamChange(false,'join')}>预览搭接宽度</button>
 {uv.map((v,i)=><label key={i}>固定点 {'UV'[i]} mm<input aria-label={`固定点 ${'UV'[i]} mm`} type="number" value={v} disabled={busy||!netEditable} onChange={e=>{setUv(uv.map((x,j)=>j===i?Number(e.target.value):x));setPending(null);}}/></label>)}
 <button disabled={busy||!netEditable||frameDirty||!valid} onClick={()=>pointChange('add')}>预览增加固定点</button><button disabled={busy||!netEditable||frameDirty||!selectedPoint} onClick={()=>pointChange('move')}>预览移动固定点</button><button disabled={busy||!netEditable||frameDirty||!selectedPoint} onClick={()=>pointChange('delete')}>预览删除固定点</button>
 <label>固定点间距 mm<input aria-label="固定点间距 mm" type="number" value={spacing} disabled={busy||!netEditable} onChange={e=>{setSpacing(Number(e.target.value));setPending(null);}}/></label><button disabled={busy||!netEditable||frameDirty||!valid} onClick={()=>propose('blanket.edit_fixed_points',{result_id:n.result_id,command:{action:'spacing',panel_key:panel,start_uv_mm:uv,end_uv_mm:[uv[0]+40,uv[1]],spacing_mm:spacing}})}>预览间距布点</button>
 <label>对话修改<input aria-label="对话修改" value={chat} disabled={busy||!netEditable} onChange={e=>{setChat(e.target.value);setPending(null);}}/></label><p>支持：这条搭接换到另一边 / 固定点移开孔洞 / 这里再放宽</p><button disabled={busy||!netEditable||frameDirty||!cover} onClick={chatPreview}>预览对话修改</button>
 <button disabled={busy||!netEditable||frameDirty||!target||!valid} onClick={()=>action(async(_p,c)=>c(()=>{const selection=blanketSelection(loaded,target,chat);window.parent.postMessage({type:'satellite-drawings:chat',request_id:crypto.randomUUID(),selection},location.origin);setNotice('已请求带入宿主聊天草稿。');}))}>带入聊天草稿</button>
 <label>图纸注释<input aria-label="图纸注释" value={note} disabled={busy||!netEditable} onChange={e=>{setNote(e.target.value);setPending(null);}}/></label>{notePosition.map((v,i)=><label key={i}>文字 {'XY'[i]}<input aria-label={`文字 ${'XY'[i]}`} type="number" value={v} disabled={busy||!netEditable} onChange={e=>{setNotePosition(notePosition.map((q,j)=>i===j?Number(e.target.value):q));setPending(null);}}/></label>)}<button disabled={busy||!netEditable||frameDirty||!valid} onClick={()=>propose('drawing.edit_annotation',{result_id:n.result_id,annotation_id:'note',text:note,position:notePosition})}>预览注释布局</button>
 </details>{pending&&<div data-testid="command-preview"><p>修改预览已准备，请执行后查看结果。</p><details><summary>命令参数</summary><pre>{JSON.stringify(pending,null,2)}</pre></details><button disabled={busy||frameDirty||pending.revision!==loaded.revision.id||(pending.operation==='blanket.unfold'?(draftDirty||regularDirty||pieceLimitExceeded):pending.operation!=='blanket.edit_shape'&&!netEditable)} onClick={()=>action(async(p,c)=>{await run(p,pending.operation,pending.parameters);await refresh(p,c);})}>执行修改</button><button disabled={busy} onClick={()=>setPending(null)}>放弃待执行修改</button></div>}
 <div><button disabled={busy} onClick={()=>action(async(p,c)=>{await run(p,'history.undo');await refresh(p,c);})}>撤销修改</button><button disabled={busy} onClick={()=>action(async(p,c)=>{await run(p,'history.redo');await refresh(p,c);})}>重做修改</button></div>
 <button disabled={busy||draftDirty||regularDirty||topologyDirty||pieceLimitExceeded||cover?.status==='failed'||net?.preview_only||!cover||!!pending} onClick={()=>action(async(p,c)=>{const r=await run(p,'engineering.save'),id=r.artifacts.find((a:any)=>a.role==='engineering_bundle').id;await c(()=>{setBundle(id);localStorage.setItem(savedKey(identity,project,loaded.project.active_plan_id),id);setNotice('工程包已保存：源几何引用、参数、接缝、点与图纸。');});})}>保存工程包</button>
 <button disabled={busy||!bundle} onClick={()=>action(async(p,c)=>{await run(p,'engineering.restore',{artifact_id:bundle});await refresh(p,c);})}>恢复工程包</button>
 <button className="export-action" disabled={busy||!netEditable||pieceLimitExceeded||topologyDirty||!!pending} onClick={()=>action(exportWithPreview)}>导出并预览 DWG 草稿</button>
 <p data-manufacturing-status={net?.status||cover?.status||'not_run'}>制造状态：{readableStatus(net?.status||cover?.status||'未运行')} · 人工复核：未批准</p><p data-testid="current-state">{busy?'正在计算或导入，请稍候':pending?'有待执行修改':draftDirty||regularDirty||topologyDirty?'有未提交参数':valid?'同版本净片与图纸':cover?'罩形有效，需展开':'未生成'}</p>{net?.checks.filter((c:any)=>!['pass','passed'].includes(c.status)).map((c:any)=><p key={c.id} data-check-status={c.status} role={['fail','failed'].includes(c.status)?'alert':'status'}>{readableStatus(c.status)} · {c.reason}</p>)}{net?.checks.some((c:any)=>['pass','passed'].includes(c.status))&&<details><summary>展开检查详情</summary>{net.checks.filter((c:any)=>['pass','passed'].includes(c.status)).map((c:any)=><p key={c.id} data-check-status={c.status}>{readableStatus(c.status)} · {c.reason}</p>)}</details>}</aside></div></>}
 {loaded&&<details className="technical-details"><summary>高级诊断与旧工程重绑</summary><section><label>重绑来源修订<input aria-label="重绑来源修订" value={rebindSource} disabled={busy} onChange={e=>setRebindSource(e.target.value)}/></label><button disabled={busy||!rebindSource} onClick={()=>action(async(p,c)=>{const response=await execute(p.api,p.identity,loaded.revision,'engineering.rebind',{source_revision_id:rebindSource});const finished=await p.api.wait(response.run_id);const artifact=finished.artifacts.find((a:any)=>a.role==='revision_rebinding');const report=await p.api.json(artifact.download_url.replace('/api/v1',''));const refreshed=await p.load(project);await c(()=>{adopt(refreshed);setNotice(report.status==='valid'?'唯一映射已重放；历史保留。':'无法唯一重绑，需要重新选择；原修订和测量记录保留。');});})}>检查并重绑来源修订</button><label>曲面 U 切缝 / rad<input aria-label="曲面 U 切缝 / rad" value={surfaceCuts} disabled={busy} onChange={e=>setSurfaceCuts(e.target.value)}/></label><label>曲面分片采样 mm<input aria-label="曲面分片采样 mm" type="number" min=".00001" max="100" value={analysisDeflection} disabled={busy} onChange={e=>setAnalysisDeflection(Number(e.target.value))}/></label><button disabled={busy||selected.length!==1} onClick={()=>action(async(p,c)=>{const response=await execute(p.api,p.identity,loaded.revision,'geometry.analyze',{face_ref:selected[0],deflection_mm:analysisDeflection,cuts_u:surfaceCuts.trim()?surfaceCuts.split(',').map(Number):[]});const finished=await p.api.wait(response.run_id);const artifact=finished.artifacts.find((a:any)=>a.role==='complex_analysis');const value=await p.api.json(artifact.download_url.replace('/api/v1',''));await c(()=>setAnalysis(value));})}>测量所选曲面</button><ComplexDiagnostics value={analysis?.revision_id===loaded.revision.id?analysis:null}/></section></details>}
 <footer className="workbench-footer"><p>图纸为待复核草稿，导出后请完成工程复核。</p><details><summary>连接信息</summary><p data-testid="identity">{identity?`${identity.owner_id} / ${identity.session_id}`:'连接已中止'}</p><p>{identity?.host_mode==='dsh-account'?'账号工作台':'隔离测试环境'}</p></details></footer>
 </main>;
}

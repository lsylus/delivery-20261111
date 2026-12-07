// Shared by the workbench and the native DSH tools; source coordinates are mm.
export function automaticInstallationFrame(face,faces,instances,excluded,rotation=0,reverse=false){
 if(face?.signature.type!=='PLANE')throw Error('安装面必须是平面，请在三维视图重新选择');
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),origin=face.signature.centroid_mm;
 const normal=face.signature.normal,length=Math.hypot(...normal);
 if(!length||!Number.isFinite(length)||!origin?.every(Number.isFinite))throw Error('安装面法向无效');
 const normalUnit=normal.map(v=>v/length),body=faces.filter(f=>instances.includes(f.instance_id)&&!excluded.includes(f.instance_id));
 let weight=0,side=0;
 for(const ref of body){const area=ref.signature.area_mm2||1;weight+=area;side+=area*dot(ref.signature.centroid_mm.map((v,i)=>v-origin[i]),normalUnit);}
 const direction=(weight&&side/weight<0?-1:1)*(reverse?-1:1),z=normalUnit.map(v=>v*direction);
 const seed=Math.abs(z[0])<.9?[1,0,0]:[0,1,0],projection=dot(seed,z),raw=seed.map((v,i)=>v-projection*z[i]),scale=Math.hypot(...raw),x0=raw.map(v=>v/scale);
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const y0=cross(z,x0),angle=rotation*Math.PI/180,x=x0.map((v,i)=>v*Math.cos(angle)+y0[i]*Math.sin(angle)),y=cross(z,x);
 return {origin,x_axis:x,y_axis:y,z_axis:z,units:'mm',handedness:'right'};
}

export function installationParameters(revision,targets,excluded,face,frame){
 const saved=revision.parameters||{},sameScope=JSON.stringify([...(saved.target_instances||[])].sort())===JSON.stringify([...targets].sort())&&JSON.stringify([...(saved.excluded_instances||[])].sort())===JSON.stringify([...excluded].sort());
 const compatible=saved.rule_version==='blanket-v1'?structuredClone(saved):{};
 const policy=compatible.envelope_policy||'feature_composite_v1';
 if(!['feature_composite_v1','regular_box_v1','regular_cylinder_v1'].includes(policy))throw Error('installation_selection_requires_regular_policy');
 return {...compatible,schema_version:1,model_ref:revision.model_ref,target_instances:targets,excluded_instances:excluded,installation_face:face,
  installation_frame:frame,envelope_policy:policy,allowance:compatible.allowance||{mode:'linear_xyz',factors:[1.05,1.05,1.05],anchor:'installation_bottom_center'},
  included_faces:sameScope?compatible.included_faces||[]:[],excluded_faces:sameScope?compatible.excluded_faces||[]:[],openings:[],
  piece_limit:compatible.piece_limit||10,layer_count:compatible.layer_count||1,volume_ratio_reference:compatible.volume_ratio_reference||1.2,
  opening_options:compatible.opening_options||{shape:'rectangle',padding_mm:0,size_scale:1},
  cut_edges:[],fold_edges:[],unfold_base_panel:null,overlaps:[],fixed_points:[],rule_version:'blanket-v1'};
}

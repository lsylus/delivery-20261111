import {installationCatalog,installationTool} from './installation-selection.mjs';
import {operations,operationEnvelope} from './operation-envelope.mjs';
export {operations,operationEnvelope} from './operation-envelope.mjs';
export function toolCatalog(module) {
  return [{name:`satellite_${module}_operation`,description:'Submit a version-bound operation; a run_id is not completion. Query the run before reporting success. Edits/export require current result_id; export is draft:true only.',inputSchema:{type:'object',properties:{operation:{type:'string',enum:operations.filter(o=>!o.startsWith(module==='paint'?'blanket.':'paint.'))},parameters:{type:'object'}},required:['operation','parameters'],additionalProperties:false}},
    {name:`satellite_${module}_run`,description:'Query completion or request cancellation of an authorized run.',inputSchema:{type:'object',properties:{run_id:{type:'string',pattern:'^[a-zA-Z0-9_-]+$'},action:{type:'string',enum:['status','cancel']}},required:['run_id','action'],additionalProperties:false}},...(module==='blanket'?installationCatalog:[])];
}
export async function callTool(module,request,context) {
  if(!toolCatalog(module).some(t=>t.name===request.name)||!context)throw Error('host_identity_not_configured');
  const {identity,revision,api}=await context();
  if(identity.module!==module)throw Error('wrong_module');
  if(request.name===`satellite_${module}_run`){
    const args=request.arguments;
    if(!args||Object.keys(args).sort().join(',')!=='action,run_id'||!/^[a-zA-Z0-9_-]+$/.test(args.run_id)||!['status','cancel'].includes(args.action))throw Error('invalid_run_request');
    return api(`/runs/${args.run_id}`+(args.action==='cancel'?'/cancel':''),{method:args.action==='cancel'?'POST':'GET'});
  }
  if(module==='blanket'&&installationCatalog.some(tool=>tool.name===request.name))return installationTool(request,{identity,revision,api},parameters=>{
    const envelope=operationEnvelope(identity,revision,'blanket.generate',parameters);
    return api(`/projects/${envelope.project_id}/operations`,{method:'POST',body:JSON.stringify(envelope)});
  });
  const envelope=operationEnvelope(identity,revision,request.arguments.operation,request.arguments.parameters);
  return api(`/projects/${envelope.project_id}/operations`,{method:'POST',body:JSON.stringify(envelope)});
}

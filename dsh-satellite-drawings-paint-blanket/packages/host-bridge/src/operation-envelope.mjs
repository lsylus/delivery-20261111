export const operations=Object.freeze(['geometry.analyze','engineering.rebind','paint.recommend','paint.generate','paint.generate_batch','paint.edit_regions','blanket.analyze_scope','blanket.detect_installation','blanket.generate','blanket.edit_shape','blanket.unfold','blanket.edit_seams','blanket.edit_fixed_points','drawing.edit_annotation','drawing.export','engineering.save','engineering.restore','history.undo','history.redo']);
export function operationEnvelope(identity,revision,operation,parameters={},key=crypto.randomUUID()) {
  if(!operations.includes(operation))throw Error('unknown_operation');
  if(operation.startsWith('paint.')&&identity.module!=='paint'||operation.startsWith('blanket.')&&identity.module!=='blanket')throw Error('wrong_module');
  return {schema_version:1,module:identity.module,operation,project_id:revision.model_ref.project_id,model_ref:revision.model_ref,expected_revision:revision.id,selection_refs:revision.selection,parameters,overrides:revision.overrides,idempotency_key:key};
}

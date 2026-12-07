// The DSH author DSL omits JSON Schema bounds; runtime tools validate them too.
function value(schema){
 const node={type:schema.type||'string'};
 for(const key of ['description','title','enum','const','default','examples'])if(Object.hasOwn(schema,key))node[key]=schema[key];
 if(node.type==='array')node.items=value(schema.items||{type:'string'});
 if(node.type==='object'){
  node.additionalProperties=schema.additionalProperties!==false;
  if(schema.properties)node.properties=properties(schema);
 }
 return node;
}
function properties(schema){return Object.fromEntries(Object.entries(schema.properties||{}).map(([key,property])=>[key,{...value(property),...((schema.required||[]).includes(key)?{required:true}:{})}]));}
export const nativeToolParameters=tool=>properties(tool.inputSchema);

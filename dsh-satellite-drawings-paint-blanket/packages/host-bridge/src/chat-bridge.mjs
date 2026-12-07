import {validateSelection} from './selection-context.mjs';
export function acceptChat(event,{origin,source,current,seen}) {
  if(!source||event.source!==source||event.origin!==origin) throw Error('untrusted_message');
  const d=event.data;
  if(!d||d.type!=='satellite-drawings:chat'||typeof d.request_id!=='string'||d.request_id.length>100||seen.has(d.request_id)) throw Error('invalid_message');
  const selection=validateSelection(d.selection,current);
  if(d.intent!==undefined&&(d.intent!=='select_installation'||selection.module!=='blanket'))throw Error('invalid_message_intent');
  seen.add(d.request_id);
  if(seen.size>1024) seen.delete(seen.values().next().value);
  if(d.intent==='select_installation')return '请使用包覆插件，为当前选中的部件规划完整包覆范围：安装面、需要包覆的结构和保持露出的局部结构，并生成真实组合预览。\n包覆要求：'+selection.annotation+'\n先读取真实安装面候选，并分析整体实体内部的几何特征；等待分析完成后，结合用户要求和装配关系决定安装面及局部露出范围。小特征不能默认不包，例如电机的径向端子可以需要包覆，而输出轴和同轴凸台可以需要露出。不确定时询问。安装面保持不包覆。等待预览完成后再回报范围和检查结果；不自动导出图纸。后续通过对话纠正时，重新核对当前版本并更新范围。';
  return `请检查当前选中对象（${selection.module}）。\n${JSON.stringify(selection)}`;
}
// Ordinary edits only enter a draft. A dedicated user-clicked installation request
// may use the mounted host's submit action after authoritative context checks.
export function attachChat({window,iframe,getCurrent,setDraft,getDraft,dispatchInstallation}) {
  const seen=new Set(); let disposed=false;
  let pending=Promise.resolve();
  const receive=event=>{
    if(disposed||event.origin!==window.location.origin||event.source!==iframe.contentWindow||event.data?.type!=='satellite-drawings:chat')return;
    // Serialize asynchronous authority checks; detach invalidates all pending callbacks.
    pending=pending.then(async()=>{
    try {
      if(disposed)return;
      const current=await getCurrent();
      if(disposed)return;
      const draft=acceptChat(event,{origin:window.location.origin,source:iframe.contentWindow,current,seen});
      let result={ok:true,dispatch:'draft'};
      if(event.data.intent==='select_installation'&&dispatchInstallation)result=await dispatchInstallation(draft,current);
      else setDraft([getDraft(),draft].filter(Boolean).join('\n\n'));
      if(!disposed)iframe.contentWindow.postMessage({type:'satellite-drawings:chat-result',request_id:event.data.request_id,session_id:current.session_id,...result},window.location.origin);
    } catch { /* Untrusted messages never produce replies or side effects. */ }
    });
  };
  window.addEventListener('message',receive);
  return ()=>{disposed=true;seen.clear();window.removeEventListener('message',receive);};
}

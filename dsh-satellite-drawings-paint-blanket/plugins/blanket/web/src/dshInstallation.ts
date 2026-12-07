export function requestInstallationChoice(selection:any,signal?:AbortSignal,host:Window=window):Promise<'submitted'|'draft'>{
 if(host.parent===host)return Promise.reject(Error('请从 DSH 会话侧栏打开工作台，再交给 DSH 规划包覆。'));
 return new Promise((resolve,reject)=>{
  const request=crypto.randomUUID();
  const cleanup=()=>{clearTimeout(timer);host.removeEventListener('message',receive);signal?.removeEventListener('abort',aborted);};
  const aborted=()=>{cleanup();reject(Error('会话已切换，选面请求已停止。'));};
  const receive=(event:MessageEvent)=>{
   const value=event.data;
   if(event.origin!==host.location.origin||event.source!==host.parent||value?.type!=='satellite-drawings:chat-result'||value.request_id!==request||value.session_id!==selection.session_id)return;
   cleanup();
   if(!value.ok){reject(Error(value.code==='chat_input_busy'?'选面范围已保存。聊天输入框已有内容或正在发送，请处理后再交给 DSH 规划包覆。':'DSH 当前会话不可用，请重新打开工作台。'));return;}
   resolve(value.dispatch==='submitted'?'submitted':'draft');
  };
  const timer=setTimeout(()=>{cleanup();reject(Error('未收到 DSH 响应，请确认工作台从当前 DSH 会话打开后重试。'));},12000);
  host.addEventListener('message',receive);signal?.addEventListener('abort',aborted,{once:true});
  if(signal?.aborted){aborted();return;}
  host.parent.postMessage({type:'satellite-drawings:chat',intent:'select_installation',request_id:request,selection},host.location.origin);
 });
}

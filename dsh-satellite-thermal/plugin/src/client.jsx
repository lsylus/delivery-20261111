import React, {useEffect,useRef,useState} from 'react'
import {thermalDraft} from './chat-bridge.mjs'
import {workspaceEntry,workspaceLabel} from './workspace.mjs'
const button={padding:'7px 12px',border:'1px solid #ccd8dd',borderRadius:8,background:'#edf6f4',color:'#155d58',cursor:'pointer',fontSize:12}
function ThermalPanel({sessionId,useInput,inputActions,onClose}) {
  const iframe=useRef(null)
  const input=useInput(s=>s)
  const live=useRef({sessionId,input,inputActions});live.current={sessionId,input,inputActions}
  const [notice,setNotice]=useState('')
  useEffect(()=>{
    const receive=event=>{
      if(event.origin!==location.origin||event.source!==iframe.current?.contentWindow)return
      const d=event.data
      if(d?.type!=='satellite-thermal:chat')return
      let ok=false,message
      try {
        const current=live.current
        if(current.sessionId!==sessionId||!current.inputActions)throw new Error('请先选择当前 DSH 会话。')
        current.inputActions.setDraft(thermalDraft(d,sessionId,current.input?.draft||''))
        ok=true;message='已带入当前会话草稿，请点击机器人或输入框编辑后发送。'
      } catch(error) {message=error.message}
      setNotice(message)
      iframe.current?.contentWindow?.postMessage({type:'satellite-thermal:chat-result',requestId:d.requestId,sessionId,ok,message},location.origin)
    }
    window.addEventListener('message',receive)
    return()=>window.removeEventListener('message',receive)
  },[sessionId])
  useEffect(()=>setNotice(''),[sessionId])
  const params=new URLSearchParams()
  if(sessionId)params.set('sessionId',sessionId)
  if(onClose)params.set('agentPage','1')
  return <div style={{height:'100%',minHeight:0,display:'flex',flexDirection:'column'}}>
    {onClose&&<header className="agent-workspace-header"><strong>热设计</strong><button type="button" style={button} onClick={onClose}>关闭</button></header>}
    {notice&&<button style={button} onClick={()=>setNotice('')} role="status">{notice} ×</button>}
    <div className={onClose?'agent-workspace-body':undefined} style={{padding:0,display:'flex',flex:1,minHeight:0,overflow:'hidden'}}>
      {!sessionId?<p style={{padding:24}}>请点击下方机器人创建或选择会话，再关联热设计项目。</p>
        :<iframe key={sessionId} ref={iframe} title="卫星热建模" src={`/satellite-thermal/?${params}`} style={{border:0,width:'100%',flex:1,minHeight:0}} />}
    </div>
  </div>
}
function ThermalEntry({activeTab,onSelectTab,title}) {
  return <button type="button" className="custom-agent-tab" aria-expanded={activeTab===workspaceEntry.key} aria-controls="custom-agent-workspace" onClick={()=>onSelectTab(workspaceEntry.key)}><strong>{title??'热设计'}</strong><small>建模 · 参数 · 运行</small></button>
}
function SettingsCard({rpc}) {
  const [url,setUrl]=useState('http://127.0.0.1:8790'),[token,setToken]=useState(''),[configured,setConfigured]=useState(false),[status,setStatus]=useState('')
  const call=(op,p={})=>rpc.call('/api',`satellite-thermal/${op}`,p)
  useEffect(()=>{call('settings').then(r=>{if(r.ok){setUrl(r.value.serviceUrl);setConfigured(r.value.tokenConfigured)}}).catch(e=>setStatus(e.message))},[rpc])
  const action=async op=>{setStatus('连接中…');try{const r=await call(op,{serviceUrl:url,...(token?{token}:{})});if(!r.ok)throw Error(r.error.message);if(op==='configure'){setConfigured(r.value.tokenConfigured);setToken('');setStatus('连接设置已保存。')}else setStatus(`热服务已连接。${r.value.solver?.message||''}`)}catch(e){setStatus(e.message)}}
  return <div style={{padding:24,maxWidth:700}}><h3>卫星热建模</h3><p>连接独立热建模服务。COMSOL 在 5090 的独立计算进程中运行，项目和运行记录由热服务保存。</p><label>热服务地址<input value={url} onChange={e=>setUrl(e.target.value)} style={{display:'block',width:'100%',padding:9,margin:'8px 0 16px'}}/></label><label>服务访问令牌（{configured?'已配置，留空保留':'本机服务可留空'}）<input type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)} style={{display:'block',width:'100%',padding:9,margin:'8px 0 16px'}}/></label><div style={{display:'flex',gap:8}}><button style={button} onClick={()=>action('configure')}>保存连接</button><button style={button} onClick={()=>action('check')}>检查连接</button><a href="/satellite-thermal/" target="_blank" rel="noreferrer" style={button}>打开工作台</a></div><p role="status">{status}</p></div>
}
export const inject=['slots','connection','sidebarRight','sidebarRightTabs']
export function apply(ctx) {
  ctx.slots.inject('custom.agent.nav',()=>ctx.slots.register({name:'custom.agent.nav',id:workspaceEntry.id,order:workspaceEntry.order,metadata:workspaceEntry,label:workspaceLabel},ThermalEntry))
  ctx.slots.inject('custom.agent.workspace',()=>ctx.slots.register({name:'custom.agent.workspace',key:workspaceEntry.key},ThermalPanel))
  ctx.effect(()=>ctx.sidebarRightTabs.register({id:'satellite-thermal',kind:'satellite-thermal',title:()=> '热建模',keepMounted:true,guide:[{id:'thermal-workbench',order:21,title:()=> '热建模工作台'}]}))
  ctx.slots.inject('sidebar.right.pane.tab',()=>ctx.slots.register({name:'sidebar.right.pane.tab',key:'satellite-thermal'},ThermalPanel))
  ctx.slots.inject('settings.plugins.tab',()=>ctx.slots.register({name:'settings.plugins.tab',id:'satellite-thermal',label:()=> '卫星热建模',order:21,inject:()=>({rpc:ctx.connection.rpc})},SettingsCard))
}

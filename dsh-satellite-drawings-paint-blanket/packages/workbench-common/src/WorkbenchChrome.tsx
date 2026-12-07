import React from 'react';

export function WorkbenchHeader({title,description,connected,busy,connecting=false}:{title:string;description:string;connected:boolean;busy:boolean;connecting?:boolean}){
 return <header className="workbench-header">
  <div className="workbench-heading"><span className="workbench-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></svg></span><div><p className="eyebrow">卫星工程 · 图纸工作台</p><h1>{title}</h1><p className="workbench-description">{description}</p></div></div>
  <span className="badge" data-testid="mode" data-state={busy?'busy':connected?'connected':'offline'} role="status">{busy?'处理中':connecting?'连接中':connected?'已连接':'未连接'}</span>
 </header>;
}

export function WorkflowSteps({steps,active}:{steps:string[];active:number}){
 return <ol className="workflow-steps" aria-label="出图流程">{steps.map((step,index)=><li key={step} data-state={index<active?'complete':index===active?'active':'pending'} aria-current={index===active?'step':undefined}><span className="step-number" aria-hidden="true">{index<active?'✓':String(index+1).padStart(2,'0')}</span><span>{step}</span></li>)}</ol>;
}

export function EmptyWorkbench({project,kind}:{project:string;kind:'paint'|'blanket'}){
 return <section className="workbench-empty" aria-label="开始绘图">
  <div className="empty-illustration" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none"><path d="M16 9h23l10 10v36H16V9Z"/><path d="M38 9v12h11M24 31h17M24 38h17M24 45h10"/><path d="m8 19 8-5M49 46l8-5"/></svg></div>
  <p className="eyebrow">从一个模型开始</p><h2>{project?'工程已准备好，导入 STEP 模型':'创建你的第一张'+(kind==='paint'?'喷涂':'包覆')+'图纸'}</h2>
  <p>{project?'点击上方「导入 STEP」，选择需要处理的模型。':'点击「新建工程」，再导入需要处理的 STEP 模型。'}</p>
  <div className="empty-guide"><span><b>01</b> 导入模型</span><span><b>02</b> {kind==='paint'?'选择目标板面':'选择包覆对象'}</span><span><b>03</b> 生成并检查图纸</span></div>
  <p className="empty-note">{kind==='paint'?'支持平面与共面板面组，可在三维模型中直接选面。':'在三维视图中选择设备，交给 DSH 规划包覆，再预览并展开裁片。'}</p>
 </section>;
}

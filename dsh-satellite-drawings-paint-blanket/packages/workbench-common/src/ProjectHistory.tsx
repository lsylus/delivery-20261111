import React,{useEffect,useState} from 'react';
import type {LiveProvider} from './providers';

type SavedProject={id:string;name:string;filename:string|null;created_at:string;revision:string;instance_count:number;plan_count:number};
type Plan={id:string;name:string;revision:string;active:boolean};
type Choice={kind:'project';id:string}|{kind:'plan';id:string}|{kind:'new';name:string};
type Props={provider:LiveProvider|null;project:string;revision:string|null;busy:boolean;dirty:boolean;
 onOpen:(id:string)=>Promise<void>;onCreate:(name:string)=>Promise<void>;onActivate:(id:string)=>Promise<void>};

export function ProjectHistory({provider,project,revision,busy,dirty,onOpen,onCreate,onActivate}:Props){
 const [open,setOpen]=useState(false),[projects,setProjects]=useState<SavedProject[]>([]),[plans,setPlans]=useState<Plan[]>([]);
 const [loading,setLoading]=useState(false),[error,setError]=useState(''),[query,setQuery]=useState(''),[name,setName]=useState('');
 const [reload,setReload]=useState(0),[hasMore,setHasMore]=useState(false),[pending,setPending]=useState<Choice|null>(null);
 useEffect(()=>{
  if(!open||!provider)return;
  let current=true;setLoading(true);setError('');
  Promise.all([provider.api.json('/projects'),project?provider.api.json('/projects/'+project+'/plans'):Promise.resolve({plans:[]})])
   .then(([history,saved])=>{if(current){setProjects(history.projects);setHasMore(history.has_more);setPlans(saved.plans);}})
   .catch(e=>{if(current)setError(/404|405/.test(String(e))?'当前出图服务尚未支持历史工程，请更新服务后再使用。':String(e));})
   .finally(()=>{if(current)setLoading(false);});
  return()=>{current=false;};
 },[open,provider,project,revision,reload]);
 async function perform(choice:Choice){
  setPending(null);
  if(choice.kind==='project')await onOpen(choice.id);
  else if(choice.kind==='plan')await onActivate(choice.id);
  else {await onCreate(choice.name);setName('');}
 }
 function choose(choice:Choice){if(dirty)setPending(choice);else void perform(choice);}
 const planPlaceholder=provider?.identity.module==='paint'?'例如：安装板喷涂、侧板喷涂':'例如：电机包覆、设备二包覆';
 const filtered=projects.filter(p=>(p.filename+' '+p.name).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 return <section className="project-history">
  <button type="button" aria-expanded={open} disabled={!provider||busy} onClick={()=>{setOpen(v=>!v);setPending(null);}}>历史工程与部件方案</button>
  {open&&<div className="history-content">
   <div className="history-heading"><div><h2>历史工程</h2><p>直接打开已保存的模型与方案，无需重新导入 STEP。</p></div>
    <button disabled={loading||busy} onClick={()=>setReload(v=>v+1)}>刷新历史</button></div>
   {loading&&<p role="status">正在读取历史工程…</p>}
   {error&&<p role="alert">{error}</p>}
   {!error&&<><label>查找工程或模型<input aria-label="查找工程或模型" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="输入 STEP 文件名或工程名称"/></label>
    <ul className="history-projects">{filtered.map(p=><li key={p.id}>
     <div><strong>{p.filename||p.name}</strong><p>{p.filename?p.name+' · ':''}{new Date(p.created_at).toLocaleDateString('zh-CN')} · {p.filename?p.instance_count+' 个装配节点 · '+p.plan_count+' 个部件方案':'尚未导入模型'}</p></div>
     <button disabled={busy||loading} aria-current={p.id===project?'true':undefined} onClick={()=>choose({kind:'project',id:p.id})}>{p.id===project?'重新打开':'打开工程'}</button>
    </li>)}</ul>
    {!loading&&!filtered.length&&<p>{query?'没有匹配的工程。':'还没有历史工程。新建工程并导入模型后会自动保存在这里。'}</p>}
    {hasMore&&<p>当前展示最近创建的 100 个工程。</p>}
    {project&&revision&&<div className="history-plans"><h3>当前工程的部件方案</h3><p>多个方案共用已导入的模型，各自保留选择、参数和图纸。</p>
     <div className="plan-list">{plans.map(plan=><button key={plan.id} aria-pressed={plan.active} disabled={busy||loading||plan.active} onClick={()=>choose({kind:'plan',id:plan.id})}>{plan.name}{plan.active?' · 当前':''}</button>)}</div>
     <div className="new-plan"><label>新方案名称<input aria-label="新方案名称" maxLength={120} value={name} onChange={e=>setName(e.target.value)} placeholder={planPlaceholder}/></label>
      <button disabled={busy||loading||!name.trim()} onClick={()=>choose({kind:'new',name:name.trim()})}>同一模型新建部件方案</button></div>
    </div>}
   </>}
   {pending&&<div className="history-confirm" role="alert"><p>当前有未提交的参数或选择。继续切换会放弃这些界面修改，已提交的方案仍保留。</p>
    <button disabled={busy} onClick={()=>void perform(pending)}>放弃未提交修改并继续</button><button disabled={busy} onClick={()=>setPending(null)}>留在当前方案</button></div>}
  </div>}
 </section>;
}

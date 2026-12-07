import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {clientPlugin} from '../../packages/host-bridge/src/client.jsx';
const components:any={};
clientPlugin('blanket').apply({effect:(fn:Function)=>fn(),sidebarRightTabs:{register:()=>()=>{}},sidebarRight:{},slots:{inject:(_slot:string,fn:Function)=>fn(),register:(meta:any,component:any)=>{if(meta.name==='custom.agent.workspace')components[meta.key]=component;return()=>{};}}});
function Host(){
 const [draft,setDraft]=useState(''),[submitted,setSubmitted]=useState<string[]>([]);
 const current=useRef<any>({draft:'',phase:'plain',attachmentIds:[],occurrences:[]});
 const change=(text:string)=>{current.current={...current.current,draft:text};setDraft(text);};
 const Panel=components['satellite-blanket'],session=new URLSearchParams(location.search).get('session');
 const inputActions={setDraft:change,persistDraft:()=>{},submit:()=>{const text=current.current.draft;setSubmitted(values=>[...values,text]);change('');}};
 return <main style={{padding:0,maxWidth:'none'}}><div style={{height:'1250px'}}><Panel sessionId={session} useInput={(select:Function)=>select(current.current)} inputActions={inputActions}/></div>
  <label>联调聊天输入<textarea data-testid="chat-draft" value={draft} onChange={event=>change(event.target.value)}/></label><output data-testid="submitted-count">{submitted.length}</output><pre data-testid="submitted-request">{submitted.at(-1)}</pre>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Host/>);

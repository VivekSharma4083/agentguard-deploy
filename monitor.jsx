import React,{useState} from 'react'
import {Activity,Clock3,Copy as CopyIcon,Check,KeyRound,ShieldCheck,Radio,Download,Play,RefreshCw} from 'lucide-react'

const times=[[0,'External requests only'],[5,'Every 5 minutes'],[15,'Every 15 minutes'],[60,'Hourly'],[360,'Every 6 hours'],[1440,'Daily']]
function period(n){return times.find(t=>t[0]===n)?.[1]||'Every minute'}
function Frequency({value,choose}){
 return <label>Scheduled checks<select value={value} onChange={e=>choose(+e.target.value)}>
  {times.map(([n,t])=><option key={n} value={n}>{t}</option>)}
 </select></label>
}
export function Enable({persist,enable,safe,interval,choose,watch,existing}){
 return <section className={'guard-enable'+(persist?' active':'')}>
  {!watch&&<label><input type="checkbox" checked={persist} onChange={e=>enable(e.target.checked)}/>
    <span>Keep monitoring after I leave</span></label>}
  {persist&&<>
    {!watch&&safe&&<Frequency value={interval} choose={choose}/>}
    <small>{watch?'Check for completed n8n executions every minute. Only new executions are eligible.':
      'Route live requests through your private webhook. '+(safe&&interval?'The first scheduled test starts shortly. Repeated calls may incur charges.':'No scheduled calls. Send an external request to trigger a check.')}</small>
    <small>AgentGuard will encrypt and save these settings and credentials on the server. Disconnect to remove them.{existing?' Replacing a connection invalidates its old relay key.':''}</small>
  </>}
 </section>
}
function Copy({value,label}){
 const [text,set]=useState('')
 return <button className="quiet" type="button" onClick={async()=>{
   try{await navigator.clipboard.writeText(value);set('Copied')}catch{set('Select manually')}
   setTimeout(()=>set(''),1800)
 }}>{text==='Copied'?<Check/>:<CopyIcon/>}{text||label}</button>
}
function download(url){
 const payload={name:'Route through AgentGuard',active:false,settings:{executionOrder:'v1'},nodes:[
 {name:'Send a test',id:'start',type:'n8n-nodes-base.manualTrigger',typeVersion:1,position:[0,0],parameters:{}},
 {name:'Your message',id:'input',type:'n8n-nodes-base.set',typeVersion:3.4,position:[230,0],parameters:{
  assignments:{assignments:[{id:'task',name:'input',type:'string',value:'Account locked\nI need a refund for a duplicate card payment on an invoice.'}]},options:{}}},
 {name:'AgentGuard',id:'guard',type:'n8n-nodes-base.httpRequest',typeVersion:4.2,position:[460,0],parameters:{
  method:'POST',url,authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',
  sendBody:true,specifyBody:'json',jsonBody:'={{ { input: $json.input } }}',
  sendHeaders:true,headerParameters:{parameters:[{name:'Idempotency-Key',value:"={{ 'workflow-' + $workflow.id + '-' + $execution.id + '-' + $runIndex + '-' + $itemIndex }}"}]},
  options:{timeout:155000,redirect:{redirect:{followRedirects:false}}}}},
 {name:'Approved answer',id:'approved',type:'n8n-nodes-base.noOp',typeVersion:1,position:[690,0],parameters:{}}
 ],connections:{}}
 for(let i=0;i<3;i++)payload.connections[payload.nodes[i].name]={main:[[{node:payload.nodes[i+1].name,type:'main',index:0}]]}
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}))
 link.download='agentguard-relay.json';link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),15000)
}
function Relay({id,token}){
 const url=location.origin+'/relay/'+id
 const [show,reveal]=useState(false)
 return <>
  <h4>Send live requests here</h4>
  <p>In your caller’s HTTP action, choose POST and paste this URL. Map a text field named <code>input</code> to your message. Only approved replies are returned in <code>output</code>.</p>
  <div className="relay-url"><code>{url}</code><Copy value={url} label="Copy URL"/></div>
  {token?<div className="token-box"><b>Save your relay key now</b>
    <p>Shown once. Add a header named <code>Authorization</code>. Copy the full value below, including Bearer.</p>
    <div className="row"><input aria-label="Relay header" readOnly autoComplete="off" type={show?'text':'password'} value={'Bearer '+token}/>
    <button className="quiet" onClick={()=>reveal(!show)}>{show?'Hide':'Show'}</button><Copy value={'Bearer '+token} label="Copy header"/></div>
   </div>:<p>Use the Authorization header you saved. Rotate the key if you lost it.</p>}
  <details><summary>Use with n8n</summary>
   <p>Import this file in the calling workflow. Set Header Auth on AgentGuard, edit the sample message and run it. The file contains no keys. Keep the receiving workflow separate to avoid a loop.</p>
   <button className="kit-file" onClick={()=>download(url)}><Download/>Download n8n action</button>
  </details>
 </>
}

export function Connected({agent,token,close}){
 const watch=agent.provider==='executions'
 return <div className="no-code">
  <div className="test-banner good"><span><ShieldCheck/></span><div><small>{agent.name}</small><h3>Monitoring enabled</h3></div></div>
  <p>{watch?'AgentGuard will check saved runs of this workflow, even when this browser is closed.':
  agent.monitor.minutes?period(agent.monitor.minutes)+' · Checks continue on the server while you are away.':'Ready for external calls. Requests that bypass the relay are not monitored.'}</p>
  {!watch&&<Relay id={agent.id} token={token}/>}
  <button className="primary" onClick={close}>Done <Check/></button>
 </div>
}

export function MonitorCard({agent,open}){
 const monitor=agent.monitor
 return <div className="guard-card">
  <span><Radio/>{agent.state==='paused'?'Monitoring paused':agent.provider==='executions'?'Watching n8n':'Relay enabled'}</span>
  <small>{period(monitor.minutes)}</small>
  {agent.state==='enabled'&&!!monitor.due&&<small>Next check · {new Date(monitor.due).toLocaleString()}</small>}
  <button className="quiet" onClick={open}><Clock3/>Manage monitoring</button>
 </div>
}
export function ManageMonitor({agent,api,refresh,lock,busy,close,clear,replace}){
 const [interval,choose]=useState(agent.monitor.minutes),[token,show]=useState(''),[error,fail]=useState(''),[notice,say]=useState('')
 const [confirm,ask]=useState('')
 const watch=agent.provider==='executions'
 async function submit(action){
  if(busy)return
  if(['remove','rotate'].includes(action)&&confirm!==action){ask(action);return}
  ask('');lock(true);fail('');say('')
  try{
   const path='live/agents/'+agent.id
   const r=action==='check'?await api(path+'/check',{}):await api(path+'/monitor',{action,minutes:interval})
   if(action==='remove'){clear();close()}
   else if(r.key)show(r.key)
   else say(action==='check'?'Saved check · '+r.phase:'Schedule updated')
   refresh()
  }catch(e){fail(e.message)}finally{lock(false)}
 }
 return <section className="no-code guard-manager">
  <div className="direct-title"><Activity/>{agent.name}</div>
  {watch?<p>Checks the latest 50 saved executions every minute. Only completed runs from the last 15 minutes are considered. {agent.monitor.repeatable?'A failed execution may be retried once using the current workflow.':'Monitoring only. No automatic reruns.'}</p>:<>
   {agent.monitor.repeatable?<><Frequency value={interval} choose={choose}/>
     <button className="quiet" disabled={busy||interval===agent.monitor.minutes} onClick={()=>submit('schedule')}><RefreshCw/>Update schedule</button></>:
    <p>Single attempt only. Replace settings to enable safe retries or recurring tests.</p>}
   <button className="primary" disabled={busy||agent.state!=='enabled'} onClick={()=>submit('check')}><Play/>{busy?'Working…':'Run saved check'}</button>
   {notice&&<p role="status">{notice}</p>}
   <Relay id={agent.id} token={token}/>
   <button className="quiet" disabled={busy} onClick={()=>submit('rotate')}><KeyRound/>{confirm==='rotate'?'Invalidate old key and rotate':'Rotate relay key'}</button>
  </>}
  <p>For privacy, saved credentials are never shown again. Replacing settings requires entering them again.</p>
  <div className="actions"><button className="quiet" disabled={busy} onClick={replace}>Replace settings</button>
   <button className="text-btn warn" disabled={busy} onClick={()=>submit('remove')}>{confirm==='remove'?'Confirm stop and erase':'Stop and erase settings'}</button></div>
  {error&&<p className="alert" role="alert">{error}</p>}
 </section>
}

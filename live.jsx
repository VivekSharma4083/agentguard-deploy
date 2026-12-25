import {scopedFetch,members} from './accounts'
import React,{useEffect,useState,useRef} from 'react'
import {Activity,ArrowUpRight,Radio,Copy,X,Plus,Check,Pause,Play,KeyRound,ShieldCheck,Download,ChevronRight,TriangleAlert,Clock3,Plug,RotateCw,Server} from 'lucide-react'

const names={started:'Started',retry:'Retrying',passed:'Passed',recovered:'Recovered',blocked:'Blocked'}
const reasons={mismatch:'Fields differ',invalid_output:'Invalid output',validation:'Validation failed',timeout:'Tool timed out',exception:'Tool exception',paused:'Agent paused',deadline:'Deadline missed'}
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour12:false})
const count=n=>n.toLocaleString()
const host=window.location.origin
const snippets=[
`from agentguard_live import AgentGuard

# Call inside your agent, before committing a change.
def guarded_step(propose, source):
    with AgentGuard() as agent:
        return agent.step(
            "Prepare record",
            lambda feedback: propose(feedback),
            expected=source,
            retry_safe=True,
        )`,
`import { AgentGuard } from './agentguard_live.mjs'

export async function guardedStep(propose, source) {
  const agent = new AgentGuard()
  return agent.step(
    'Prepare record',
    feedback => propose(feedback),
    {expected: source, retrySafe: true}
  )
}`]
function CopyButton({value,label='Copy'}){
 const [ok,set]=useState('')
 return <button type="button" className="quiet" onClick={async()=>{
   try{await navigator.clipboard.writeText(value);set('Copied')}catch{set('Select manually')}
   setTimeout(()=>set(''),1800)
 }}>{ok==='Copied'?<Check/>:<Copy/>}{ok||label}</button>
}
function agentState(a,now){
 if(a.state!=='enabled')return a.state
 if(!a.seen)return 'waiting'
 return now-a.seen<=45000?'online':'idle'
}
function Policy({value,change,disabled}){
 return <label>Automatic retries<select aria-label="Automatic retries" disabled={disabled} value={value} onChange={e=>change(Number(e.target.value))}>
  <option value={0}>Off · block on failure</option>
  <option value={1}>Retry once</option>
  <option value={2}>Retry up to twice</option>
 </select></label>
}
function Dialog({title,close,children}){
 const el=useRef()
 useEffect(()=>{
   const node=el.current
   node.showModal()
   return ()=>node.close()
 },[])
 return <dialog ref={el} aria-label={title} className="connect-dialog" onCancel={e=>{e.preventDefault();close()}}>
   <div className="card-title"><h3><Plug/>{title}</h3><button className="icon" aria-label="Close" onClick={close}><X/></button></div>
   {children}
 </dialog>
}
function Setup({secret,close}){
 const [lang,choose]=useState(0),[show,reveal]=useState(false)
 const file=lang?'agentguard_live.mjs':'agentguard_live.py'
 return <>
   {secret&&<div className="token-box"><b>Save this key now</b><p>Shown once. Keep it in your agent’s secret store, outside prompts and source control.</p>
     <div className="row"><input aria-label="Agent key" type={show?'text':'password'} autoComplete="off" readOnly value={secret}/>
     <button className="quiet" onClick={()=>reveal(!show)}>{show?'Hide':'Show'}</button><CopyButton value={secret}/></div></div>}
   <div className="toggle">{['Python','Node.js'].map((name,i)=><button key={name} aria-pressed={lang===i} onClick={()=>choose(i)}>{name}</button>)}</div>
   <h4>1. Configure your agent process</h4>
   <p>Set <code>AGENTGUARD_AGENT_KEY</code> to your agent key and <code>AGENTGUARD_URL</code> to the origin below.</p>
   <div className="row api-host"><code>{host}</code><CopyButton value={host}/></div>
   {['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&<p>Loopback works on this machine. Agents on other machines need a reachable HTTPS deployment.</p>}
   <h4>2. Save the client beside your agent</h4>
   <a className="text-btn" download href={'/live/sdk/'+file}><Download/>{file}</a>
   <p>Test the connection from that directory.</p>
   <pre>{lang?`node --input-type=module -e "import {AgentGuard} from './agentguard_live.mjs'; console.log(await new AgentGuard().heartbeat())"`:'python agentguard_live.py'}</pre>
   <div className="row"><h4>3. Wrap a safe proposal step</h4><CopyButton value={snippets[lang]}/></div>
   <pre>{snippets[lang]}</pre>
   <p>Pass your own proposal function and a trusted flat string record. Feedback starts empty and includes the failure reason and affected fields on retry. Use only the returned, approved output.</p>
   <p>Exact checks send both records for comparison. For private data, use a local <code>validate</code> callback instead of <code>expected</code>. Set timeouts in your tools. Never enable retry for a nonrepeatable write.</p>
   {lang===0&&<details><summary>Run a LangGraph agent with Ollama <ChevronRight/></summary>
      <p>Install LangGraph in your Python environment and make qwen2.5:0.5b available in Ollama. Set OLLAMA_URL if Ollama runs elsewhere. Save this example beside the client.</p>
      <a className="text-btn" download href="/live/sdk/live_example.py"><Download/>live_example.py</a>
      <p>Run <code>python live_example.py</code>. To test recovery, set <code>INJECT_MAPPING_FAULT=1</code> in the agent process and allow a retry. The first proposal deliberately uses the wrong field name.</p>
   </details>}
   <button className="primary" onClick={close}>Done <Check/></button>
 </>
}
function ConnectionDialog({action,call,close,busy,failure,agent}){
 const [name,edit]=useState(''),[retries,policy]=useState(1)
 const warning=action==='revoke'?'This permanently disables the key. Future calls will be denied. Past events will remain available.':
  action==='rotate'?'The previous key stops working immediately. Update your process before running more steps.':
  'New steps will be denied. In-flight calls cannot be cancelled and their outputs will be blocked if they finish while paused.'
 return <>
  {action==='new'?<form onSubmit={e=>{e.preventDefault();call('new',{name:name.trim(),retries})}}>
    <label>Agent name<input autoFocus required maxLength={72} value={name} onChange={e=>edit(e.target.value)} placeholder="Customer sync agent"/></label>
    <Policy value={retries} change={policy}/>
    <p>Only steps your code marks safe can be retried. The client withholds failed outputs and stops when retries run out.</p>
    <button className="primary" disabled={!name.trim()||busy}><KeyRound/>Create agent key</button>
  </form>:<>
    <p><b>{agent?.name}</b> · {warning}</p>
    <button className="primary" disabled={busy} onClick={()=>call(action)}>Confirm {action}</button>
  </>}
  {failure&&<div className="alert" role="alert">{failure}</div>}
 </>
}
const meta=[
 ['passed','Approved steps',ShieldCheck],['failed','Failed attempts',TriangleAlert],
 ['recovered','Recovered steps',RotateCw],['blocked','Blocked steps',Pause]
]
function Feed({events,onFocus}){
 const [expanded,set]=useState(null)
 return <div className="stream">{events.map(e=>
  <div key={e.id} className={'log-item '+e.phase}>
   <button className="log-line" aria-expanded={expanded===e.id} onClick={()=>set(expanded===e.id?null:e.id)}>
    <time title={new Date(e.event_time).toLocaleString()}>{clock(e.event_time)}</time>
    <span className="signal"><i/>{names[e.phase]}</span>
    <span className="step-name">{e.label}<small>{reasons[e.reason]||e.check_type} · Attempt {e.attempt}</small></span>
    <code>{e.elapsed==null?'—':count(e.elapsed)+' ms'}</code>
    <ChevronRight/>
   </button>
   {expanded===e.id&&<div className="event-info">
     <p>Run <code>{e.run_key}</code><br/>Step <code>{e.step_key}</code></p>
     <small>{e.safe?'Marked safe to retry':'Single attempt only'} · {e.check_type} check</small>
     {e.fields.length>0&&<p>Fields: {e.fields.join(', ')}</p>}
     {e.phase==='blocked'&&<p>Inspect the source and any external effects. Restart from a verified checkpoint with a fresh run ID.</p>}
     <button className="text-btn" onClick={()=>onFocus(e.run_key)}>Isolate this run <ArrowUpRight/></button>
   </div>}
  </div>
 )}</div>
}
export function LiveAgents({api}){
 const [data,setData]=useState(null),[id,select]=useState(''),[run,focus]=useState(''),[filter,change]=useState('all')
 const [modal,dialog]=useState(''),[secret,store]=useState(''),[busy,lock]=useState(false),[error,fail]=useState(''),[offline,lost]=useState('')
 const [stamp,refresh]=useState(0)
 useEffect(()=>{
   let disposed=false,timer,controller
   async function poll(){
     clearTimeout(timer)
     controller?.abort()
     if(document.hidden)return
     controller=new AbortController()
     const current=controller
     const timeout=setTimeout(()=>current.abort(),10000)
     try{
       const query=new URLSearchParams(id?{agent:id,...(run?{run}:{})}:{})
       const response=await scopedFetch('/live?'+query,{signal:current.signal})
       if(!response.ok||response.redirected)throw Error()
       const snapshot=await response.json()
       if(!disposed&&current===controller){
         setData(snapshot);lost('')
         if(!id&&snapshot.agents.length)select(snapshot.agents.find(a=>a.state!=='revoked')?.id||snapshot.agents[0].id)
       }
     }catch{
       if(!disposed&&current===controller&&!document.hidden)lost('Feed unavailable. Showing last known data. Check your connection or reload to sign in.')
     }finally{
       clearTimeout(timeout)
       if(!disposed&&current===controller&&!document.hidden)timer=setTimeout(poll,1800)
     }
   }
   poll()
   document.addEventListener('visibilitychange',poll)
   return ()=>{disposed=true;clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',poll)}
 },[id,run,stamp])
 const agents=data?.agents||[],current=agents.find(a=>a.id===id)
 const events=(data?.events||[]).filter(e=>e.agent===id&&(!run||run===e.run_key))
 const stalled=(data?.stalled||[]).filter(s=>s.agent===id&&(!run||run===s.run_key))
 const list=events.filter(e=>filter==='all'||(filter==='fail'?e.reason:e.phase===filter))
 function switchTo(value){select(value);focus('');change('all');fail('')}
 function close(){if(!busy){dialog('');store('');fail('')}}
 async function call(action,body={}){
   if(busy)return
   lock(true);fail('')
   try{
     const result=await api(action==='new'?'live/agents':'live/agents/'+id,action==='new'?body:{action,...body})
     if(result.key){
       store(result.key);switchTo(result.id);dialog('setup')
     }else dialog('')
     refresh(n=>n+1)
   }catch(e){fail(e.message)}
   finally{lock(false)}
 }
 async function trial(){
  if(busy)return
  lock(true);fail('')
  let agent
  try{
   agent=await api('live/agents',{name:'Browser recovery test',retries:1})
   switchTo(agent.id)
   const step={step:'map',run:crypto.randomUUID()}
   async function emit(event,want){
    const r=await fetch('/agent/events',{method:'POST',redirect:'error',credentials:'omit',
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+agent.key},body:JSON.stringify({...step,...event})})
    if(!r.ok||(await r.json()).action!==want)throw Error('Unexpected response. Inspect the step stream.')
    refresh(n=>n+1)
   }
   for(const attempt of [1,2]){
    await emit({kind:'start',label:'Map customer city',attempt,retry_safe:true,check:'exact'},'execute')
    await new Promise(resolve=>setTimeout(resolve,450))
    await emit({kind:'finish',attempt,expected:{city:'Paris'},observed:{city:attempt===1?'Rome':'Paris'}},attempt===1?'retry':'accept')
   }
  }catch(e){fail(e.message)}
  finally{
   if(agent)try{await api('live/agents/'+agent.id,{action:'revoke'})}catch{fail('Revoke the browser test key manually.')}
   lock(false);refresh(n=>n+1)
  }
 }
 const registered=current&&current.state!=='revoked'
 const message=offline||(!modal&&error)
 return <div className="live-workspace">
  <div className="mode-row">
   <span className="live-stamp"><i className={'light'+(data&&!offline?' on':'')}/>{offline?'Disconnected':data?'Live · '+clock(data.now):'Connecting…'}</span>
   <button className="connect" disabled={busy} onClick={()=>{fail('');dialog('new')}}><Plus/> Connect agent</button>
  </div>
  {members&&data&&(!agents.length||current?.name==='Browser recovery test')&&<div className="trial-box">
    <div><strong>{busy?'Checking a sample record...':current?.recovered?'Sample recovered. Test key retired.':'Try a recovery without writing code'}</strong>
    <p>This browser sends the wrong city, then retries with the correct value if AgentGuard allows it.</p></div>
    <button className="quiet" disabled={busy} onClick={trial}><Play/>Run sample</button>
  </div>}
  {message&&<div role="alert" className="alert">{message}</div>}
  {current&&<div className="agent-metrics">{meta.map(([key,title,Icon])=><div key={key}><small><Icon/>{title}</small><strong key={current[key]}>{count(current[key])}</strong></div>)}</div>}
  <div className="layout">
    <aside className="card roster">
      <div className="card-title"><h3><Server/>Connections</h3><code>{agents.length}</code></div>
      {!agents.length&&<p>{data?'No agents connected yet.':'Loading agents…'}</p>}
      <div className="agent-rows">{agents.map(a=>
        <button key={a.id} className="agent-row" aria-pressed={id===a.id} disabled={busy} onClick={()=>switchTo(a.id)}>
          <span className={'beacon '+agentState(a,data.now)}><Radio/></span>
          <span>{a.name}<small>{agentState(a,data.now)} · {a.seen?clock(a.seen):'No signal yet'} · {a.id.slice(-5)}</small></span>
          <ChevronRight/>
        </button>
      )}</div>
      {registered&&<div className="connection-actions">
        <Policy value={current.retries} disabled={busy||!!offline} change={retries=>call('policy',{retries})}/>
        <p>Retries apply only to steps marked safe. Idle means no contact in 45 seconds.</p>
        <div className="actions">
         <button className="quiet" disabled={busy} onClick={()=>dialog('setup')}><Plug/>Setup</button>
         {current.state==='paused'?<button className="quiet" disabled={busy} onClick={()=>call('resume')}><Play/>Resume</button>:<button className="quiet" disabled={busy} onClick={()=>dialog('pause')}><Pause/>Pause</button>}
        </div>
        <div className="row"><button className="text-btn" disabled={busy} onClick={()=>dialog('rotate')}>Rotate key</button><button className="text-btn warn" disabled={busy} onClick={()=>dialog('revoke')}>Revoke key</button></div>
      </div>}
    </aside>
    <section className="card live-feed">
      <div className="card-title"><h3><Activity/>Step stream</h3>{current&&<select aria-label="Event type" value={filter} onChange={e=>change(e.target.value)}>
        <option value="all">All events</option><option value="fail">Failures</option><option value="recovered">Recoveries</option><option value="blocked">Blocked</option>
      </select>}</div>
      {current&&<div className="row"><small>{current.name} · Latest 80 events</small>{run&&<button className="quiet" onClick={()=>focus('')}>All runs <X/></button>}</div>}
      {stalled.map(s=><div className="alert" key={s.run_key}><Clock3/>No completion by deadline · {s.label}<button onClick={()=>{focus(s.run_key);change('all')}}>View run</button></div>)}
      {list.length?<Feed events={list} onFocus={r=>{focus(r);change('all')}}/>:
        <div className="live-empty">
          <div className="antenna"><Radio/></div>
          <h4>{!data?'Connecting…':!current?'Bring an agent online':events.length?'No matching events':'Waiting for a step'}</h4>
          <p>{!current?'Create a scoped key, add the Python or Node.js client and wrap the steps you want to guard.':events.length?'Change the event filter to show more activity.':'The first guarded call will appear here. A heartbeat only updates connection status.'}</p>
          {!current&&data&&<button className="quiet" onClick={()=>dialog('new')}><Plug/>Connect your first agent</button>}
        </div>}
    </section>
  </div>
  {modal&&<Dialog close={close} title={{new:'Connect agent',setup:'Agent setup',pause:'Pause agent',rotate:'Rotate key',revoke:'Revoke key'}[modal]}>
    {modal==='setup'?<Setup secret={secret} close={close}/>:<ConnectionDialog {...{call,busy,close}} failure={error} action={modal} agent={current}/>}
  </Dialog>}
 </div>
}

import {scopedFetch,members} from './accounts'
import React,{useEffect,useState,useRef} from 'react'
import {Activity,ArrowUpRight,Radio,Copy,X,Plus,Check,Pause,Play,KeyRound,ShieldCheck,Download,ChevronRight,TriangleAlert,Clock3,Plug,RotateCw,Server,Search,FlaskConical,GitBranch,RefreshCw} from 'lucide-react'
import {Welcome,Sandbox,Trace,Lab} from './review'
import {Direct} from './direct'
import {MonitorCard,ManageMonitor} from './monitor'
import {Orbit,Workflow,CodeXml,Users} from 'lucide-react'
import {configurePython,n8nWorkflow} from './integration.mjs'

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
 if(a.monitor)return a.provider==='executions'?'watching':a.monitor.minutes?'scheduled':'relay'
 if(!a.seen)return 'waiting'
 if(a.provider)return 'tested'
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
 useEffect(()=>{el.current.scrollTop=0},[title])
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
const writeExamples=[`# Supply a stable run ID and operation ID.
with AgentGuard(run_id=job_id) as guard:
    saved = guard.write_verified(
        "save-record", save_once, read_record,
        expected=trusted_record, retry_reads=True
    )`,`const guard = new AgentGuard({runId: jobId})
const saved = await guard.writeVerified(
  'save-record', saveOnce, readRecord,
  {expected: trustedRecord, retryReads: true}
)`]
const providers=[
 ['OpenAI','Agents SDK or client',Orbit,'Runner','run_sync() or await run()'],
 ['LangGraph','Compiled graph',GitBranch,'graph','invoke() or await ainvoke()'],
 ['CrewAI','Crew execution',Users,'crew','kickoff() or await kickoff_async()'],
 ['n8n','No code · Import JSON',Workflow],
 ['Custom','Python or Node.js',CodeXml]
]
function GuideDownload({workflow}){
 const [error,fail]=useState('')
 const filename=workflow?'agentguard-n8n.json':'agentguard_live.py'
 async function save(){
  fail('')
  try{
   let content
   if(workflow)content=JSON.stringify(n8nWorkflow(host),null,2)
   else{
    const response=await scopedFetch('/live/sdk/agentguard_live.py')
    if(!response.ok||response.redirected)throw Error('Client unavailable. Check your connection and try again.')
    content=configurePython(await response.text(),host)
   }
   const link=document.createElement('a')
   link.href=URL.createObjectURL(new Blob([content],{type:workflow?'application/json':'text/plain'}))
   link.download=filename
   link.click()
   setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }catch(e){fail(e.message)}
 }
 return <><button type="button" className="kit-file" onClick={save}><Download/>{filename}</button>
 {error&&<p className="alert" role="alert">{error}</p>}</>
}
function Guide({provider,secret}){
 const [client,choose]=useState(false)
 const [name,,,variable,methods]=providers[provider]
 if(name==='n8n')return <div className="connection-guide">
  <h4>1. Import into n8n</h4>
  <GuideDownload workflow/>
  <p>In a new workflow choose <b>⋯ → Import from File</b>. The workflow is inactive and contains no secrets.</p>
  <h4>2. Add one Header Auth credential</h4>
  <p>Set Name to <code>Authorization</code> and Value to <code>Bearer </code> followed by your key. Select it in both <b>AgentGuard start</b> and <b>AgentGuard finish</b>.</p>
  {secret&&<CopyButton value={'Bearer '+secret} label="Copy header value"/>}
  <h4>3. Execute workflow</h4>
  <p>Test the sample, then replace the sample node with your AI Agent. Return one item per input with a nonempty <code>output</code> string. Connect later actions to <b>Approved output</b>.</p>
  <p>Only the verdict and run metadata leave n8n. The workflow blocks failures without repeating tools.</p>
 </div>
 const isClient=provider===0&&client
 const target=isClient?'client':variable
 const code='from agentguard_live import monitor\n'+target+' = monitor('+target+')'
 return <div className="connection-guide">
  <h4>1. Save beside your Python script</h4>
  <GuideDownload/>
  <p>Python 3.10+ · This file includes the server address. AgentGuard needs no extra packages or model credentials.</p>
  {provider===0&&<div className="toggle">{['Agents SDK','OpenAI client'].map((label,i)=><button key={label} aria-pressed={Number(client)===i} onClick={()=>choose(!!i)}>{label}</button>)}</div>}
  <h4>2. Add two lines</h4>
  <p>{isClient?'After creating your OpenAI or AsyncOpenAI client':provider===0?'After importing Runner from agents':provider===1?'After compiling your graph':'After creating your crew'}. Use your variable name.</p>
  <div className="kit-code"><pre>{code}</pre><CopyButton value={code} label="Copy code"/></div>
  <h4>3. Run your agent as usual</h4>
  <p>Paste your agent key at the hidden terminal prompt or set <code>AGENTGUARD_AGENT_KEY</code> in your environment. Watch for the first call here.</p>
  <details><summary>Coverage and safe retries <ChevronRight/></summary>
   <p>Tracks {isClient?'responses.create() and chat.completions.create()':methods}. One non-streaming call creates one run. Nested tools are not individually traced. The default check catches errors and missing results. Add a local rule for correctness.</p>
   <pre>{target+' = monitor('+target+', validate=my_check)'}</pre>
   <p>Return True from <code>my_check(result)</code> to release the native result. Add <code>retry_safe=True</code> only if the entire call and all its tools can safely run again.</p>
  </details>
 </div>
}
function Setup({secret,close,agent,provider,selectProvider,offline}){
 const [show,reveal]=useState(false)
 const connected=agent?.seen&&agent.state==='enabled'
 return <>
  <div className="kit-status">
   <select aria-label="Integration guide" value={provider} onChange={e=>selectProvider(Number(e.target.value))}>
    {providers.map(([name],i)=><option key={name} value={i}>{name}</option>)}
   </select>
   <span role="status" className={connected&&!offline?'verified':''}><Radio/>{offline?'Reconnecting':agent?.state==='paused'?'Agent paused':connected?'Signal received':'Waiting for signal'}</span>
  </div>
  {secret?<div className="token-box"><b>Save your agent key</b><p>Shown once. Keep it out of prompts and source control.</p>
    <div className="row"><input aria-label="Agent key" type={show?'text':'password'} autoComplete="off" readOnly value={secret}/>
    <button className="quiet" onClick={()=>reveal(!show)}>{show?'Hide':'Show'}</button><CopyButton value={secret}/></div></div>:
    <p>Use the key you saved for this agent. If you lost it, rotate the key from the agent menu.</p>}
  {['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&<p>Local server. For agents on other machines or n8n Cloud, download the guide from your public HTTPS deployment.</p>}
  {provider===4?<ManualSetup/>:<Guide key={provider} provider={provider} secret={secret}/>}
  <button className="primary" onClick={close}>Done <Check/></button>
 </>
}
function ManualSetup(){
 const [lang,choose]=useState(0)
 const file=lang?'agentguard_live.mjs':'agentguard_live.py'
 return <>
   <div className="toggle">{['Python','Node.js'].map((name,i)=><button key={name} aria-pressed={lang===i} onClick={()=>choose(i)}>{name}</button>)}</div>
   <h4>1. Configure your agent process</h4>
   <p>Set <code>AGENTGUARD_AGENT_KEY</code> to your agent key and <code>AGENTGUARD_URL</code> to the origin below.</p>
   <div className="row api-host"><code>{host}</code><CopyButton value={host}/></div>
   <h4>2. Save the client beside your agent</h4>
   <a className="text-btn" download href={'/live/sdk/'+file}><Download/>{file}</a>
   <p>Test the connection from that directory.</p>
   <pre>{lang?`node --input-type=module -e "import {AgentGuard} from './agentguard_live.mjs'; console.log(await new AgentGuard().heartbeat())"`:'python agentguard_live.py'}</pre>
   <div className="row"><h4>3. Wrap a safe proposal step</h4><CopyButton value={snippets[lang]}/></div>
   <pre>{snippets[lang]}</pre>
   <p>Pass your own proposal function and a trusted flat string record. Feedback starts empty and includes the failure reason and affected fields on retry. Use only the returned, approved output.</p>
   <p>Exact checks send both records for comparison. For private data, use a local <code>validate</code> callback instead of <code>expected</code>. Set timeouts in your tools. Never enable retry for a nonrepeatable write.</p>
   <details><summary>Verify a saved record <ChevronRight/></summary>
     <p>Supply a write function and a separate, read-only lookup, both without arguments. Only the lookup can retry. Include a stable record ID in the expected result. If a check fails the write may have happened. Reconcile before continuing.</p>
     <pre>{writeExamples[lang]}</pre><CopyButton value={writeExamples[lang]} label="Copy example"/>
   </details>
   {lang===0&&<details><summary>Run a LangGraph agent with Ollama <ChevronRight/></summary>
      <p>Install LangGraph in your Python environment and make qwen2.5:0.5b available in Ollama. Set OLLAMA_URL if Ollama runs elsewhere. Save this example beside the client.</p>
      <a className="text-btn" download href="/live/sdk/live_example.py"><Download/>live_example.py</a>
      <p>Run <code>python live_example.py</code>. To test recovery, set <code>INJECT_MAPPING_FAULT=1</code> in the agent process and allow a retry. The first proposal deliberately uses the wrong field name.</p>
   </details>}
 </>
}
function ConnectionDialog({action,call,close,busy,failure,agent,provider,selectProvider}){
 const [custom,edit]=useState(null),[retries,policy]=useState(1)
 const name=custom??(providers[provider][0]+(provider===3?' workflow':' agent'))
 const warning=action==='revoke'&&agent?.provider?'This stops monitoring, invalidates relay access and removes saved settings. Past events remain available.':
  action==='revoke'?'This permanently disables the key. Future calls will be denied. Past events will remain available.':
  action==='rotate'?'The previous key stops working immediately. Update your process before running more steps.':
  'New steps will be denied. In-flight calls cannot be cancelled and their outputs will be blocked if they finish while paused.'
 return <>
  {action==='new'?<form onSubmit={e=>{e.preventDefault();call('new',{name:name.trim(),retries:provider===3?0:retries})}}>
    <p>Choose how your agent runs. Your model credentials stay with you.</p>
    <div className="kit-grid" role="group" aria-label="Choose integration">
     {providers.map(([title,description,Icon],i)=><button type="button" key={title} aria-pressed={i===provider} disabled={busy} onClick={()=>selectProvider(i)}>
      <Icon/><span>{title}<small>{description}</small></span>{i===provider&&<Check/>}
     </button>)}
    </div>
    <label>Agent name<input required maxLength={72} value={name} onChange={e=>edit(e.target.value)} placeholder="Customer sync agent"/></label>
    {provider===3?<p>Import a ready-to-test workflow. A failed check stops the run without repeating your agent.</p>:
    <details><summary>Retry settings <ChevronRight/></summary>
     <Policy value={retries} change={policy}/>
     <p>Only operations you explicitly mark safe can retry. All other failures stop the run.</p>
    </details>}
    <button className="primary" disabled={!name.trim()||busy}><KeyRound/>Create agent key</button>
  </form>:<>
    <p><b>{agent?.name}</b> · {warning}</p>
    <button className="primary" disabled={busy} onClick={()=>call(action)}>Confirm {agent?.provider&&action==='revoke'?'disconnect':action}</button>
  </>}
  {failure&&<div className="alert" role="alert">{failure}</div>}
 </>
}
const meta=[
 ['passed','Approved steps',ShieldCheck],['failed','Failed attempts',TriangleAlert],
 ['recovered','Recovered steps',RotateCw],['blocked','Blocked steps',Pause]
]
function Feed({events,onFocus,review}){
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
     <div className="actions"><button className="text-btn" onClick={()=>review(e.run_key)}>Review run <GitBranch/></button>
      <button className="text-btn" onClick={()=>onFocus(e.run_key)}>Isolate this run <ArrowUpRight/></button></div>
   </div>}
  </div>
 )}</div>
}
// A cursor only applies to a single agent. A burst larger than the window
// replaces the window; older events remain reachable through the pager.
function useFeed(id,run,before,stamp,select){
 const [snapshot,set]=useState(),[offline,lost]=useState('')
 const scope=[id,run,before].join(':')
 useEffect(()=>{
  let disposed=false,timer,controller,head=0,idle=0,errors=0,revision
  async function poll(){
   clearTimeout(timer)
   controller?.abort()
   if(document.hidden||disposed)return
   controller=new AbortController()
   const current=controller
   const timeout=setTimeout(()=>current.abort(),15000)
   try{
    const query=new URLSearchParams(id?{agent:id,...(run?{run}:{}),...(before?{before}:head?{after:head}:{})}:{roster:true})
    if(revision)query.set('revision',revision)
    const r=await scopedFetch('/live?'+query,{signal:current.signal})
    if(!r.ok||r.redirected)throw Error()
    const next=await r.json()
    if(disposed||current!==controller)return
    const incremental=!!head&&!before
    if(next.events.length)head=next.events[0].id
    idle=next.events.length?0:idle+1
    errors=0;lost('');revision=next.revision
    set(old=>{
     const agents=next.agents??old.agents
     if(!incremental||old?.scope!==scope||next.more)return {...next,agents,scope}
     const events=next.events.concat(old.events)
     return {...next,agents,scope,events:events.slice(0,80),more:old.more||events.length>80}
    })
    if(!id&&next.agents?.length)select(next.agents.find(a=>a.state!=='revoked')?.id||next.agents[0].id)
   }catch{
    if(!disposed&&current===controller&&!document.hidden){errors++;lost('Feed unavailable. Showing last known data. Retrying automatically.')}
   }finally{
    clearTimeout(timeout)
    if(!disposed&&!document.hidden&&current===controller){
     const delay=errors?Math.min(30000,2000*2**errors):before?15000:idle>6?8000:idle>2?4000:1800
     timer=setTimeout(poll,delay)
    }
   }
  }
  poll()
  document.addEventListener('visibilitychange',poll)
  return ()=>{disposed=true;clearTimeout(timer);controller?.abort();document.removeEventListener('visibilitychange',poll)}
 },[scope,stamp])
 return [snapshot,offline,snapshot?.scope===scope]
}

export function LiveAgents({api,intent}){
 const connections=useRef(new Map())
 const [testing,test]=useState(null),[automatic,auto]=useState(false)
 const [replacing,replace]=useState(false)
 const [provider,selectProvider]=useState(0)
 const [id,select]=useState(''),[run,focus]=useState(''),[filter,change]=useState('all')
 const [modal,dialog]=useState(''),[secret,store]=useState(''),[busy,lock]=useState(false),[error,fail]=useState('')
 const [stamp,refresh]=useState(0),[pages,page]=useState([0]),[search,find]=useState(''),[query,match]=useState('')
 const [view,switchView]=useState('Activity'),[reviewId,inspect]=useState(''),[cap,propose]=useState(0)
 const [progress,report]=useState(''),[sample,note]=useState(null)
 const before=pages.at(-1)
 const [data,offline,loaded]=useFeed(id,run,before,stamp,select)
 const agents=data?.agents||[],current=agents.find(a=>a.id===id)
 const events=loaded?data.events:[]
 const stalled=loaded?data.stalled:[]
 const list=events.filter(e=>(filter==='all'||(filter==='fail'?e.reason:e.phase===filter))&&
    [e.label,e.step_key,e.run_key,e.reason,...e.fields].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 const runs=[...new Set(events.map(e=>e.run_key))]
 const roster=agents.filter(a=>(a.name+' '+a.id+' '+agentState(a,data.now)).toLowerCase().includes(query.trim().toLowerCase()))
 function isolate(value){focus(value);page([0]);change('all');find('')}
 function switchTo(value){select(value);isolate('');fail('');match('');inspect('');switchView('Activity')}
 function close(){if(!busy){dialog('');store('');fail('')}}
 function review(key){
   inspect(key);switchView('Run review')
   requestAnimationFrame(()=>document.querySelector('.live-feed')?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'}))
 }
 function reviewPolicy(limit){propose(limit);dialog('policy')}
 function direct(agent=null,quick=false,settings=false){test(agent);auto(quick);replace(settings);fail('');dialog('direct')}
 function connect(){direct()}
 function quickTest(){direct(agents.find(a=>a.provider==='router'&&a.state==='enabled'&&a.retries>0),true)}
 function advanced(){selectProvider(0);fail('');dialog('new')}
 function remember(agent,index){
   selectProvider(index)
   try{localStorage.setItem('guard-guide-'+agent,String(index))}catch{}
 }
 function guide(action){
   let value=0
   try{value=Number(localStorage.getItem('guard-guide-'+id))}catch{}
   selectProvider(providers[value]?value:0)
   dialog(action)
 }
 useEffect(()=>{if(intent)connect()},[intent])
 async function call(action,body={}){
   if(busy)return
   lock(true);fail('')
   try{
     const result=await api(action==='new'?'live/agents':'live/agents/'+id,action==='new'?body:{action,...body})
     if(action==='revoke')connections.current.delete(id)
     if(result.key){
       remember(result.id,provider)
       store(result.key);switchTo(result.id);dialog('setup')
     }else dialog('')
     refresh(n=>n+1)
   }catch(e){fail(e.message)}
   finally{lock(false)}
 }
 async function trial({actual,target,safe}){
  if(busy)return
  lock(true);fail('');report('Creating test key…')
  let agent,outcome
  try{
   agent=await api('live/agents',{name:'Browser recovery test',retries:safe?1:0})
   const step={step:'map',run:crypto.randomUUID()}
   async function emit(event){
    const r=await fetch('/agent/events',{method:'POST',redirect:'error',credentials:'omit',
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+agent.key},body:JSON.stringify({...step,...event})})
    if(!r.ok)throw Error('Check failed. Inspect the step stream.')
    return r.json()
   }
   for(const attempt of [1,2]){
    report(attempt===1?'Checking the output…':'Retrying the draft…')
    const start=await emit({kind:'start',label:'Map customer city',attempt,retry_safe:safe,check:'exact'})
    if(start.action!=='execute')throw Error('The sample was denied.')
    const verdict=await emit({kind:'finish',attempt,expected:{city:target},observed:{city:attempt===1?actual:target}})
    if(verdict.action==='retry'&&safe)continue
    outcome={id:agent.id,phase:verdict.phase,run:step.run}
    break
   }
  }catch(e){fail(e.message)}
  finally{
   if(agent){
    const previous=agent.id
    let revoked=false
    try{await api('live/agents/'+agent.id,{action:'revoke'});revoked=true}catch{}
    select(previous);isolate('');inspect('');switchView('Activity');match('')
    if(!revoked)fail('The sample key is still active. Select Revoke key to disable it.')
    note(outcome?{...outcome,revoked}:null)
   }
   lock(false);dialog('');report('');refresh(n=>n+1)
  }
 }
 const registered=current&&current.state!=='revoked'
 const message=offline||(!modal&&error)
 const sampleVisible=sample?.id===id&&sample
 const isEmpty=data&&!agents.length&&!id
 return <div className="live-workspace">
  {message&&<div role="alert" className="alert">{message}<button onClick={()=>refresh(n=>n+1)}>Refresh</button></div>}
  {!data&&!offline&&<div className="card" role="status">Loading connections…</div>}
  {!data?null:isEmpty&&members?<Welcome {...{connect,busy,quickTest}} sample={()=>dialog('sample')}/>:<>
  <div className="mode-row fleet-bar">
   <span className="live-stamp"><i className={'light'+(data&&!offline?' on':'')}/>{offline?'Offline':data?before?'History':'Live · '+clock(data.now):'Connecting…'}</span>
   <div className="actions">
   <button className="quiet" disabled={busy} onClick={quickTest}><Play/>Run live test</button>
   {members&&<button className="quiet" disabled={busy} onClick={()=>dialog('sample')}><FlaskConical/>Test a step</button>}
   <button className="connect" disabled={busy} onClick={connect}><Plus/> Connect agent</button></div>
  </div>
  {sampleVisible&&<div className="trial-box" role="status">
    <div><strong>{({recovered:'Sample recovered on attempt 2',blocked:'Sample blocked safely',passed:'Sample passed on the first try'})[sample.phase]}</strong>
    <p>{sample.phase==='recovered'?'The city differed. AgentGuard approved the corrected draft.':sample.phase==='blocked'?'The cities differed and the step did not allow retries.':'The cities matched.'} {sample.revoked?'Test key retired.':''}</p></div>
    <button className="quiet" onClick={()=>review(sample.run)}><GitBranch/>Review run</button>
  </div>}
  {current&&<div className="agent-metrics" aria-label="Lifetime totals for this connection">{meta.map(([key,title,Icon])=><div key={key}><small><Icon/>{title}</small><strong key={current[key]}>{count(current[key])}</strong></div>)}</div>}
  <div className="layout fleet">
    <aside className="card roster">
      <div className="card-title"><h3><Server/>Connections</h3><code>{agents.length}</code></div>
      {agents.length>3&&<input type="search" className="agent-find" placeholder="Find an agent or status" aria-label="Find agent" value={query} onChange={e=>match(e.target.value)}/>}
      {!roster.length&&<p>{agents.length?'No matches.':data?'No agents connected yet.':'Loading agents…'}</p>}
      <div className="agent-rows">{roster.map(a=>
        <button key={a.id} className="agent-row" aria-pressed={id===a.id} disabled={busy} onClick={()=>switchTo(a.id)}>
          <span className={'beacon '+agentState(a,data.now)}><Radio/></span>
          <span>{a.name}<small>{agentState(a,data.now)} · {a.seen?clock(a.seen):'No signal yet'} · {a.id.slice(-5)}</small></span>
          <ChevronRight/>
        </button>
      )}</div>
      {registered&&<div className="connection-actions">
        {current.monitor&&<MonitorCard agent={current} open={()=>dialog('monitor')}/>}
        {current.provider&&(!current.monitor||current.provider!=='executions')&&<button className="primary" disabled={busy||current.state!=='enabled'} onClick={()=>direct(current)}><Play/>{current.provider==='executions'?'Set up monitoring':'Test this agent'}</button>}
        <Policy value={current.retries} disabled={busy||!!offline} change={reviewPolicy}/>
        <p>Only safe steps can retry. <button className="lab-link" onClick={()=>switchView('Retry lab')}>Compare limits</button></p>
        <div className="actions">
         {!current.provider&&<button className="quiet" disabled={busy} onClick={()=>guide('setup')}><Plug/>Setup</button>}
         {current.state==='paused'?<button className="quiet" disabled={busy} onClick={()=>call('resume')}><Play/>Resume</button>:<button className="quiet" disabled={busy} onClick={()=>dialog('pause')}><Pause/>Pause</button>}
        </div>
        <div className="row">{!current.provider&&<button className="text-btn" disabled={busy} onClick={()=>guide('rotate')}>Rotate key</button>}<button className="text-btn warn" disabled={busy} onClick={()=>dialog('revoke')}>{current.provider?'Disconnect':'Revoke key'}</button></div>
      </div>}
    </aside>
    <section className="card live-feed" key={id}>
     <div className="feed-head"><h3>{current?.name||'Step stream'}</h3>
       <button className="icon" aria-label="Refresh feed" onClick={()=>refresh(n=>n+1)}><RefreshCw/></button></div>
     {current&&<div className="feed-tabs">{[['Activity',Activity],['Run review',GitBranch],['Retry lab',FlaskConical]].map(([title,Icon])=><button key={title} aria-current={view===title?'page':undefined} onClick={()=>switchView(title)}><Icon/>{title}</button>)}</div>}
     {stalled.map(s=><div className="alert" key={s.run_key}><Clock3/>No completion by deadline · {s.label}<button onClick={()=>review(s.run_key)}>View run</button></div>)}
     {view==='Retry lab'&&current?<Lab agent={current} review={review} simulate={reviewPolicy} busy={busy||!!offline}/>:view==='Run review'&&current?
      reviewId?<Trace key={reviewId} agent={current} run={reviewId} back={()=>{inspect('');isolate('')}}/>:
      <div className="run-picker">
       <form onSubmit={e=>{e.preventDefault();review(e.currentTarget.elements.key.value.trim())}}>
        <input name="key" aria-label="Run ID" pattern="[a-zA-Z0-9_\-]{1,80}" required placeholder="Paste a run ID"/><button className="quiet">Open run</button></form>
       <p>{runs.length?'Runs on the current activity page · Latest event first':'No recent runs. Enter a run ID to review older activity.'}</p>
       {runs.map(k=>{
        const last=events.find(e=>e.run_key===k)
        return <button key={k} onClick={()=>review(k)}><GitBranch/><span>{last.label}<small>{k}</small></span><small>{names[last.phase]}</small><ChevronRight/></button>
       })}
      </div>:<>
      {current&&<div className="feed-filters">
       <div><Search/><input type="search" aria-label="Search events" placeholder="Search this page by step, field or run" value={search} onChange={e=>find(e.target.value)}/></div>
       <select aria-label="Event type" value={filter} onChange={e=>change(e.target.value)}>
        <option value="all">All events</option><option value="fail">Failures</option><option value="recovered">Recoveries</option><option value="blocked">Blocked</option>
       </select></div>}
      {run&&<button className="quiet" onClick={()=>isolate('')}>All runs <X/></button>}
      {list.length?<Feed events={list} onFocus={isolate} review={review}/>:
        <div className="live-empty">
          <div className="antenna"><Radio/></div>
          <h4>{!loaded?'Connecting…':!current?'Bring an agent online':events.length?'No matching events':'Waiting for a step'}</h4>
          <p>{!current?'Choose OpenAI, LangGraph, CrewAI, n8n or a custom Python or Node.js agent.':events.length?'Change your search or event filter.':'The first guarded call will appear here. A heartbeat only updates connection status.'}</p>
          {!current&&data&&<button className="quiet" onClick={connect}><Plug/>Connect your first agent</button>}
        </div>}
      {(before||data?.more)&&<div className="pager">
        <button className="quiet" disabled={!before} onClick={()=>page([0])}>Latest</button>
        <small>Page {pages.length}</small>
        <button className="quiet" disabled={!loaded||!data.more||!events.length} onClick={()=>page(p=>p.concat(events.at(-1).id))}>Older events</button></div>}
     </>}
    </section>
  </div>
  </>}
  {modal&&<Dialog close={close} title={{monitor:'Manage monitoring',direct:automatic?'Live recovery test':replacing?'Replace settings':testing?'Test agent':'Connect agent',new:'SDK setup',setup:'Agent setup',pause:'Pause agent',rotate:'Rotate key',revoke:current?.provider?'Disconnect agent':'Revoke key',sample:'Browser test',policy:'Change retry limit'}[modal]}>
    {modal==='monitor'?(current?.monitor?<ManageMonitor {...{api,lock,busy,close}} agent={current} refresh={()=>refresh(n=>n+1)} clear={()=>connections.current.delete(id)} replace={()=>direct(current,false,true)}/>:<p>Monitoring has stopped.</p>):
    modal==='direct'?<Direct api={api} advanced={advanced} existing={testing} auto={automatic} local={data?.local_model} close={close} monitoring={data?.monitoring} replace={replacing}
      cache={connections} lock={lock} select={switchTo} refresh={()=>refresh(n=>n+1)}
      review={key=>{close();review(key)}}/>:
    modal==='setup'?<Setup {...{secret,close,provider,offline}} agent={current} selectProvider={i=>remember(id,i)}/>:modal==='sample'?<Sandbox {...{trial,busy,progress}}/>:
    modal==='policy'?<><p>Change <b>{current?.name}</b> from {current?.retries} to {cap} automatic retries? This affects future decisions, including pending safe steps.</p>
    <button className="primary" disabled={busy} onClick={()=>call('policy',{retries:cap})}>Apply limit</button>{error&&<p role="alert">{error}</p>}</>:
    <ConnectionDialog {...{call,busy,close,provider,selectProvider}} failure={error} action={modal} agent={current}/>}
  </Dialog>}
 </div>
}

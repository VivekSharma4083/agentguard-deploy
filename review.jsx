import React,{useEffect,useState,useRef} from 'react'
import {Search,ArrowRight,ArrowUpRight,Activity,FlaskConical,ShieldCheck,Download,ChevronRight,RefreshCw,Plug,Play,Layers,X,GitBranch,Clock3} from 'lucide-react'
import {scopedFetch} from './accounts'

const reasons={mismatch:'Fields differ',invalid_output:'Invalid output',validation:'Validation failed',timeout:'Tool timed out',exception:'Tool exception',paused:'Agent paused',deadline:'Deadline missed'}
const phases={started:'Started',retry:'Retry allowed',passed:'Passed',recovered:'Recovered',blocked:'Blocked'}
const evidence={execution:'Execution only',validator:'Client validator',exact:'Exact field check'}
const choices=[['Recover','Rome','Paris'],['Block','Rome','Paris'],['Pass','Paris','Paris']]
const destinations=[
 [5,'Live agents','Monitor steps, review runs and compare retry limits',Activity],
 [5,'Connect agent','OpenAI, LangGraph, CrewAI, n8n, Python or Node.js',Plug,'connect'],
 [0,'Check my data','Compare CSV or JSON files and export a repair',Layers,'files'],
 [1,'Compare two outputs','Check two proposals against one source',GitBranch,'files'],
 [4,'Verify fields','Compare a single record with a reference',ShieldCheck],
 [0,'Migration lab','Inject a fault into a synthetic migration',FlaskConical,'simulation'],
 [1,'Paired replay','Compare the same fault with and without checks',Play,'simulation'],
 [2,'Benchmark','Measure reliability across a set of scenarios',Activity],
 [3,'History','Find saved migrations and local checks',Clock3]
]
export function Finder({jump}){
 const modal=useRef(),input=useRef()
 const [query,find]=useState(''),[active,point]=useState(0)
 const list=destinations.filter(d=>(d[1]+' '+d[2]).toLowerCase().includes(query.trim().toLowerCase()))
 function open(){
  if(document.querySelector('dialog[open]'))return
  find('');point(0);modal.current.showModal();input.current.focus()
 }
 function visit(item){modal.current.close();jump(item[0],item[4])}
 useEffect(()=>{
  function shortcut(e){
   if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!e.altKey){e.preventDefault();open()}
  }
  window.addEventListener('keydown',shortcut)
  return ()=>window.removeEventListener('keydown',shortcut)
 },[])
 function keys(e){
  if(!list.length)return
  if(e.key==='Enter'){e.preventDefault();visit(list[active])}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   const i=(active+(e.key==='ArrowDown'?1:-1)+list.length)%list.length
   point(i);document.getElementById('destination-'+i)?.scrollIntoView({block:'nearest'})
  }
 }
 return <>
  <button className="find-open" title="Find a tool (Ctrl or Command + K)" aria-label="Find a tool" onClick={open}><Search/><kbd>Ctrl K</kbd></button>
  <dialog className="finder" ref={modal} aria-label="Find a tool">
   <div><Search/><input ref={input} autoComplete="off" role="combobox" aria-controls="finder-options" aria-expanded="true" aria-activedescendant={list.length?'destination-'+active:undefined} aria-label="Search tools" placeholder="What do you want to do?" value={query} onChange={e=>{find(e.target.value);point(0)}} onKeyDown={keys}/>
    <button aria-label="Close" onClick={()=>modal.current.close()}><X/></button></div>
   <section role="listbox" id="finder-options" aria-label="Tools">
    {list.map((item,i)=>{const Icon=item[3];return <button key={item[1]} id={'destination-'+i} role="option" aria-selected={active===i} onFocus={()=>point(i)} onClick={()=>visit(item)}><Icon/><span>{item[1]}<small>{item[2]}</small></span><ArrowUpRight/></button>})}
    {!list.length&&<p>No matching tool. Try “compare” or “agent”.</p>}
   </section>
  </dialog>
 </>
}

export function Sandbox({trial,busy,progress}){
 const [mode,set]=useState(0),[actual,input]=useState('Rome'),[target,expect]=useState('Paris')
 const matches=actual===target
 return <form className="sandbox" onSubmit={e=>{e.preventDefault();trial({actual,target,safe:mode!==1})}}>
  <div className="mini-head"><FlaskConical/> Interactive test</div>
  <h3>Test a step</h3>
  <p>Change the cities to see how a record check works.</p>
  <div className="case-choices">{choices.map(([title,value,truth],i)=>
   <button type="button" key={title} aria-pressed={mode===i} disabled={busy} onClick={()=>{set(i);input(value);expect(truth)}}><i/>{title}</button>)}</div>
  <div className="city-pair">
   <label>Agent output<input required disabled={busy} value={actual} maxLength={64} onChange={e=>input(e.target.value)}/></label>
   <span aria-label={matches?'Matching':'Different'}>{matches?'=':'≠'}</span>
   <label>Trusted source<input required disabled={busy} value={target} maxLength={64} onChange={e=>expect(e.target.value)}/></label>
  </div>
  <p className="case-text" aria-live="polite">{matches?'Both cities match. Expect approval on the first check.':mode===1?'Retries are off. Expect the mismatch to block this step.':'On a mismatch, the browser will retry with the trusted city.'}</p>
  <button className="primary" disabled={busy}>{busy?<RefreshCw className="rotating"/>:<Play/>}{busy?progress||'Checking…':'Run sample'}<ArrowRight/></button>
  <small>Use test values. The sample key is revoked after the run.</small>
 </form>
}

export function Welcome({connect,quickTest,sample,busy}){
 return <div className="launch-grid">
   <div className="card sandbox direct-intro">
    <div className="mini-head"><Activity/> Live recovery · No API key</div>
    <h3>Watch a failure heal</h3>
    <p>Run a ticket classifier on a misleading subject line. Watch AgentGuard detect a wrong route and retry with the full ticket.</p>
    <div className="ticket-demo"><small>INCOMING TICKET</small><b>I cannot access my account</b>
     <p>I noticed a duplicate invoice payment and need a refund. I was charged twice on my card.</p>
     <span><ShieldCheck/> Expected route · Billing</span></div>
    <button className="primary" disabled={busy} onClick={quickTest}><Play/>Run live test<ArrowRight/></button>
    <button className="quiet" onClick={sample} disabled={busy}>Test a step</button>
   </div>
   <div className="card plug-card">
    <div className="mini-head"><Plug/> Integrations</div>
    <h3>Connect your agent</h3>
    <p>Monitor OpenAI, LangGraph, CrewAI, n8n or your own HTTPS agent, even when this tab is closed.</p>
    <div className="wire" aria-hidden="true">
     <svg viewBox="0 0 480 132" preserveAspectRatio="none">
      <defs><linearGradient id="wireGradient"><stop stopColor="#9e99ff"/><stop offset=".51" stopColor="#acffdf"/><stop offset="1" stopColor="#69bbff"/></linearGradient></defs>
      {Array.from({length:23},(_,i)=><path key={i} d={`M0 ${12+5*i} C110 ${-40+i*10} 98 ${164-i*3.7} 240 66 S367 ${132-i*9} 480 ${10+i*5}`} fill="none" stroke="url(#wireGradient)" opacity={.16+.55*Math.sin(i*Math.PI/23)}/>)}
     </svg>
     <div><ShieldCheck/></div>
    </div>
    <ol>{['Choose your agent or watch an n8n workflow.','Set a rule and allow only safe retries.','Route requests or schedule ongoing checks.'].map(t=><li key={t}>{t}</li>)}</ol>
    <button className="primary" disabled={busy} onClick={connect}><Plug/>Connect agent<ArrowUpRight/></button>
   </div>
 </div>
}

function DownloadReport({data,name}){
 return <button className="quiet" disabled={!data} onClick={()=>{
   const link=document.createElement('a')
   link.download='agentguard-'+name+'.json'
   link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
 }}><Download/>Export JSON</button>
}

function useReview(path){
 const [snapshot,set]=useState(null),[error,fail]=useState(false),[version,reload]=useState(0)
 useEffect(()=>{
  if(!path)return
  const ctrl=new AbortController()
  fail(false)
  scopedFetch(path,{signal:ctrl.signal}).then(r=>{
    if(!r.ok||r.redirected)throw Error()
    return r.json()
  }).then(data=>{if(!ctrl.signal.aborted)set({path,data})}).catch(()=>{if(!ctrl.signal.aborted)fail(true)})
  return ()=>ctrl.abort()
 },[path,version])
 const refresh=()=>reload(x=>x+1)
 const result=snapshot?.path===path?snapshot.data:null
 const status=error?<div className="alert" role="alert">Review unavailable. <button onClick={refresh}>Try again</button></div>:!result?<p role="status">Loading evidence…</p>:null
 return [result,status,refresh]
}

export function Trace({agent,run,back}){
 const [pages,history]=useState([0])
 const after=pages.at(-1)
 const [result,status,refresh]=useReview('/live/agents/'+agent.id+'/runs/'+run+'?after='+after)
 const first=result?.first_failure
 return <div className="review-panel">
  <div className="panel-tools"><button className="quiet" onClick={back}>All runs</button><button className="icon" aria-label="Refresh review" onClick={refresh}><RefreshCw/></button><DownloadReport data={result&&{agent:agent.id,after,...result}} name="run-page"/></div>
  <small className="trace-id">Run · {run}</small>
  {status||<>
   <div className={'trace-first '+(first?'issue':'')}>
    <div className="mini-head">{first?'First recorded failure':'No recorded failure'}</div>
    {first?<><strong>{first.label} · {reasons[first.reason]||first.reason}</strong>
     <span>Attempt {first.attempt} · {first.fields.length?first.fields.join(', '):evidence[first.check_type]}</span>
     <p>{first.phase==='retry'?'AgentGuard allowed another attempt. Check the timeline for the result.':'The client was told to stop. Check external effects before starting over.'}</p>
    </>:<p>Only instrumented steps are visible. An execution check alone cannot verify saved data.</p>}
   </div>
   <div className="review-trail">
    {result.events.map(e=><div className={'trail-line '+e.phase} key={e.id}>
      <span className="trail-dot"/><div><b>{e.label}</b><small>{evidence[e.check_type]} · Attempt {e.attempt}</small>
      {e.reason&&<small>{reasons[e.reason]} {e.fields.join(', ')}</small>}</div>
      <div><span>{phases[e.phase]}</span><small>{new Date(e.event_time).toLocaleTimeString()}</small></div>
    </div>)}
   </div>
   <div className="pager"><button className="quiet" disabled={!after} onClick={()=>history(p=>p.slice(0,-1))}>Previous</button>
    <small>Page {pages.length} · Export includes this page and first failure</small>
    <button className="quiet" disabled={!result.more} onClick={()=>history(p=>[...p,result.events.at(-1).id])}>Next</button></div>
  </>}
 </div>
}

const outcomeLabel={accepted:'Approved',blocked:'Blocked',unknown:'Unknown'}
export function Lab({agent,review,simulate,busy}){
 const [result,status,refresh]=useReview('/live/agents/'+agent.id+'/analysis')
 const [limit,choose]=useState(agent.retries)
 const row=result?.budgets[limit]
 const pct=n=>Math.round(n*1000/result.total)/10+'%'
 return <div className="review-panel">
  <div className="panel-tools"><button className="quiet" onClick={refresh}><RefreshCw/>Refresh</button><DownloadReport data={result&&{agent:agent.id,...result}} name="retry-review"/></div>
  {status||<>
   <h3>What if the retry limit changed?</h3>
   <p>Based on {result.total} complete {result.total===1?'step':'steps'} in the latest {result.events} events. No tools run here. {result.incomplete>0&&('Excluded '+result.incomplete+' incomplete.')}</p>
   {result.total>0&&<>
    <div className="replay-facts">{[[result.first_pass,'First try'],[result.recovered,'Recovered'],[result.execution_only,'Execution only'],[result.p95_ms+' ms','p95 step time']].map(([n,t])=><div key={t}><b>{n}</b><small>{t}</small></div>)}</div>
    <div className="case-choices">{[0,1,2].map(n=><button key={n} aria-pressed={limit===n} onClick={()=>choose(n)}>{['No retries','1 retry','2 retries'][n]}</button>)}</div>
    <div className="lab-range"><span>Approval range</span><strong>{pct(row.accepted)}{row.unknown>0&&' – '+pct(row.accepted+row.unknown)}</strong></div>
    <div className="outcome-bar" aria-hidden="true">{Object.keys(outcomeLabel).map(key=><i key={key} className={key} style={{width:row[key]/result.total*100+'%'}}/>)}</div>
    <div className="outcome-key" aria-live="polite">{Object.entries(outcomeLabel).map(([k,v])=><span key={k}><i className={k}/>{v} <b>{row[k]}</b></span>)}</div>
    <p>Attempts skipped · {row.skipped} &nbsp; / &nbsp; Recoveries lost · {row.lost_recoveries}</p>
    {row.unknown>0&&<p>The range runs from every unobserved retry failing to every one succeeding.</p>}
    <details><summary>How to read this comparison</summary><p>Each step is evaluated independently, assuming it starts. Only recorded attempts count. An extra retry of a safe blocked step has an unknown outcome. Unsafe operations, pauses and deadlines stay blocked. Approval includes execution-only checks. The p95 time includes retries. This does not predict whole-run success.</p></details>
    {Object.keys(result.reasons).length>0&&<div className="cause-list"><small>First failures</small>{Object.entries(result.reasons).map(([key,n])=><span key={key}>{reasons[key]||key} · {n}</span>)}</div>}
    {agent.state!=='revoked'&&<button className="primary" disabled={busy||limit===agent.retries} onClick={()=>simulate(limit)}>{limit===agent.retries?'Current limit':'Review policy change'}<ArrowRight/></button>}
    {result.examples.length>0&&<div className="lab-examples"><div className="mini-head">Recent exceptions and recoveries</div>
     {result.examples.map(e=><button key={e.run+':'+e.step} onClick={()=>review(e.run)}>
      <div>{e.label}<small>Observed · {phases[e.observed]} in {e.attempts} {e.attempts===1?'attempt':'attempts'}</small></div>
      <span>{outcomeLabel[e.outcomes[limit]]}</span><ChevronRight/></button>)}</div>}
   </>}
  </>}
 </div>
}

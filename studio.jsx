import React,{useState,useRef,useEffect} from 'react'
import {Activity,ArrowRight,ArrowUpRight,CheckCheck,ChevronDown,ChevronRight,CircleAlert,Clock3,Code2,Columns2,Database,Download,FileJson,FlaskConical,GitCompareArrows,History as ClockHistory,Layers,Play,RefreshCw,RotateCcw,Search,ShieldCheck,SlidersHorizontal,SquareTerminal,Upload,ChartNoAxesColumn,ScanLine,FileSpreadsheet,HardDrive,Trash2,TriangleAlert,CheckCircle2} from 'lucide-react'
import {parseRows,parseObject,compareRows,repairedRows,maxSize} from './datasets.mjs'
import {LiveAgents} from './live'

const scenarios={swap:'Email and city swapped',omit:'Missing record',persistent:'Persistent mapping error',clean:'Clean migration'}
const descriptions={swap:'Reverse the email and city fields in one batch.',omit:'Drop the last row of one batch.',persistent:'Repeat the field swap even after a retry.',clean:'Use correct records to check for false alarms.'}
const batches=Array.from({length:10},(_,i)=>i+1)
const titles=[
 ['Migration','lab','Test a migration or audit an agent’s output against your own records.'],
 ['Paired','replay','Compare two policies on one fault, or test two outputs against one source.'],
 ['Policy','benchmark','Measure completion, recovery and cost across a custom test suite.'],
 ['Run','history','Find a saved migration, compare two runs or reuse their settings.'],
 ['Record','verifier','Check a single agent response against the fields you expect.'],
 ['Live','agents','Connect your own agents, watch their steps and control automatic retries.']
]
const number=n=>n.toLocaleString('en-US')
const pad=(n,d=2)=>String(n).padStart(d,'0')
const runId=r=>r.id?'Run #'+pad(r.id,4):'Sample run'
const rate=(n,total)=>total?(n/total*100).toFixed(1).replace(/\.0$/,'')+'%':'—'
const signed=n=>(n>0?'+':'')+number(n)
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
function reveal(el){
  if(el&&el.getClientRects().length)el.scrollIntoView({behavior:reduced()?'instant':'smooth',block:'start'})
}
function download(name,data){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.download='agentguard-'+name+'.json'
  document.body.append(link);link.click();link.remove()
  setTimeout(()=>URL.revokeObjectURL(link.href),10000)
}
function Export({name,data,label='Export JSON'}){
  return <button className="quiet" disabled={!data} onClick={()=>download(name,data)}><Download/>{label}</button>
}
function Title({icon:Icon,children,action}){
  return <div className="card-title"><h3><Icon/>{children}</h3>{action}</div>
}
function Toggle({items,value,onChange,label}){
  return <div className="toggle" role="group" aria-label={label}>{items.map(([key,Icon,text])=>
    <button type="button" key={String(key)} aria-pressed={value===key} onClick={()=>onChange(key)}><Icon/>{text}</button>
  )}</div>
}
function Action({busy,children,...props}){
  return <button className="primary" {...props} disabled={busy||props.disabled}>
    {busy?<RefreshCw className="rotating"/>:<Play/>}{busy?'Processing…':children}<ArrowRight/>
  </button>
}
function Warning({message}){
  return message?<div className="alert" role="alert"><CircleAlert/>{message}</div>:null
}
function Count({value}){
  const el=useRef()
  useEffect(()=>{
    const target=el.current
    if(reduced()||!value)return
    const start=performance.now()
    let frame
    function update(now){
      const t=Math.max(0,1-(now-start)/620)
      target.textContent=number(Math.round(value*(1-t**4)))
      if(t>0)frame=requestAnimationFrame(update)
    }
    frame=requestAnimationFrame(update)
    return ()=>cancelAnimationFrame(frame)
  },[value])
  return <span ref={el}>{number(value)}</span>
}
// A set of ruled surfaces, generated once per workspace. The artwork is decorative.
const Ribbon=React.memo(function Ribbon({tab}){
  const patterns=[
    [188,-85,96,180,-70,262,61,-10],
    [222,-41,42,189,-30,186,106,-50],
    [92,209,75,0,-18,185,98,167],
    [16,238,85,168,196,-70,41,8],
    [165,-27,107,135,-66,188,45,29],
    [188,-55,112,134,-4,260,52,8]
  ]
  const [a,b,c,d,e,f,g,h]=patterns[tab]
  const paths=Array.from({length:70},(_,i)=>{
    const t=i/69,mix=(x,y)=>Math.round(x*(1-t)+y*t)
    return <path key={i} d={'M-10 '+mix(74,154)+' C170 '+mix(a,e)+' 250 '+mix(b,f)+' 407 '+mix(c,g)+' C520 '+mix(231,-91)+' 630 '+mix(d,h)+' 820 '+mix(22,152)}/>
  })
  return <svg aria-hidden="true" className="ribbon" viewBox="0 0 800 165" preserveAspectRatio="none">
    <defs>
      <linearGradient id="silk"><stop stopColor="currentColor" stopOpacity="0"/><stop offset=".23" stopColor="currentColor" stopOpacity=".45"/><stop offset=".51" stopColor="currentColor"/><stop offset=".68" stopColor="var(--ink2)"/><stop offset=".89" stopColor="currentColor"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient>
      <g id="strands" fill="none" stroke="url(#silk)">{paths}</g>
    </defs>
    <use href="#strands" strokeWidth="2" opacity=".28" className="ribbon-glow"/>
    <use href="#strands" strokeWidth=".78" opacity=".87"/>
    <use href="#strands" strokeWidth="1.1" strokeDasharray="110 1100" className="shine"/>
  </svg>
})
function Dial({value,total,caption='Exact matches'}){
  const percent=total?value/total:0
  return <div className="dial">
    <svg viewBox="0 0 156 156" aria-hidden="true">
      <circle cx="78" cy="78" r="72" pathLength="120" strokeDasharray=".28 .72" strokeWidth="7" stroke="#565960"/>
      <circle cx="78" cy="78" r="61" strokeWidth="7" stroke="#ffffff12"/>
      <circle className="arc" cx="78" cy="78" r="61" pathLength="100" strokeWidth="7" strokeDasharray="100" strokeDashoffset={100*(1-percent)} strokeLinecap="round"/>
    </svg>
    <div><strong>{rate(value,total)}</strong><small>{caption}</small></div>
  </div>
}
function Stat({label,value,icon:Icon}){
  return <div className="stat"><small>{Icon&&<Icon/>}{label}</small><strong>{typeof value==='number'&&Number.isInteger(value)?<Count value={value}/>:value}</strong></div>
}
function BatchPicker({selected,onSelect,disabled=false}){
  return <div className="batch-pick" role="group" aria-label="Batch positions">
    {batches.map(n=><button key={n} type="button" aria-pressed={selected.includes(n)} disabled={disabled} onClick={()=>onSelect(n)}>{n}</button>)}
  </div>
}
function Simulator({replay,config,setConfig,busy,onSubmit,onCompare}){
  const edit=next=>setConfig(current=>({...current,...next}))
  const {scenario,guarded,fault_batch,model}=config
  const clean=scenario==='clean'
  return <section className="card setup">
    <Title icon={SlidersHorizontal} action={<button className="icon" aria-label="Reset configuration" title="Reset configuration" onClick={()=>setConfig(defaults)}><RotateCcw/></button>}>Configuration</Title>
    <form onSubmit={onSubmit}>
      <label>Scenario<select value={scenario} onChange={e=>edit({scenario:e.target.value})}>{Object.entries(scenarios).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
      <p className="hint-text">{descriptions[scenario]}</p>
      <div className="row cap">Fault batch<small>{clean?'Disabled':'Rows '+number(fault_batch*100-99)+' – '+number(fault_batch*100)}</small></div>
      <BatchPicker selected={clean?[]:[fault_batch]} disabled={clean} onSelect={n=>edit({fault_batch:n})}/>
      {!replay&&<><div className="cap">Protection</div><Toggle label="Protection" items={[[true,ShieldCheck,'Guarded'],[false,Activity,'Baseline']]} value={guarded} onChange={guarded=>edit({guarded})}/></>}
      {(replay||guarded)&&!clean?document.documentElement.hasAttribute('data-accounts')?<p className="hint-text">Repairs are checked against the source record.</p>:<><button type="button" role="switch" aria-checked={model!==null} className="switch" onClick={()=>edit({model:model===null?'qwen2.5:0.5b':null})}><span>Ollama review<small>Let a local model review repairs</small></span><i/></button>
      {model!==null&&<label>Installed model<input name="model" required maxLength={90} value={model} onChange={e=>edit({model:e.target.value})}/></label>}</>:<p className="hint-text">{clean?'No fault will be injected.':'Only the final audit checks the destination.'}</p>}
      <Action busy={busy} type="submit">{replay?'Replay both policies':'Run migration'}</Action>
    </form>
    <div className="footnote"><Database/>{replay?'Temporary · same 1,000 synthetic rows':'Saves a report · 1,000 synthetic rows'}</div>
    <button className="text-btn" onClick={onCompare}>{replay?'Use in migration lab':'Compare both policies'} <ArrowUpRight/></button>
  </section>
}
function Track({r,selected,set}){
  return <div className="batch-track" id="track">{batches.map(n=>{
    const events=r.events.filter(e=>e.batch===n)
    const state=events.some(e=>e.kind==='fault')?'Fault':events.some(e=>e.kind==='verified')?'Verified':events.length?'Baseline':'Unprocessed'
    return <button key={n} aria-pressed={selected===String(n)} className={state} title={'Batch '+n+' · '+state} onClick={()=>set(String(n)===selected?'':String(n))} style={{'--index':n}}>
      <span>{Array.from({length:7},(_,i)=><i key={i}/>)}</span>{pad(n)}
    </button>
  })}</div>
}
function Trace({r,batch,set}){
  const [query,search]=useState('')
  const events=r.events.filter(e=>(!batch||String(e.batch)===batch||(batch==='issues'&&!['verified','accepted','write'].includes(e.kind)))&&
    (e.kind+' '+e.message).toLowerCase().includes(query.toLowerCase()))
  return <section className="card traces">
    <Title icon={SquareTerminal} action={<span className="tiny">{events.length} events</span>}>Execution trace</Title>
    <div className="tools-row">
      <div className="search-box"><Search/><input type="search" aria-label="Search events" placeholder="Search trace…" value={query} onChange={e=>search(e.target.value)}/></div>
      <select id="filter" aria-label="Event filter" value={batch} onChange={e=>set(e.target.value)}><option value="">All events</option><option value="issues">Recovery events</option>{batches.map(n=><option value={n} key={n}>Batch {pad(n)}</option>)}</select>
    </div>
    <div className="trace-list" key={batch}>{events.map((e,i)=><div className={'event '+e.kind} key={i}><code>B{pad(e.batch)}</code><b>{e.kind}</b><span>{e.message}</span></div>)}
      {!events.length&&<p>No events match these filters.</p>}
    </div>
    {r.id&&<a className="text-btn" href={'/runs/'+r.id} target="_blank" rel="noreferrer">Open raw trace <ArrowUpRight/></a>}
  </section>
}
function Overview({r,config}){
  const [batch,set]=useState('')
  const fault=r.events.find(e=>e.evidence)
  const mismatch=config.scenario!==r.scenario||config.guarded!==r.guarded||config.fault_batch!==r.fault_batch||config.model!==(r.model||null)
  return <>
    <section className="card overview">
      <Title icon={Activity} action={<span className={'pill '+(r.matches===1000?'good':'warn')}>{r.status}</span>}>{runId(r)}</Title>
      <div id="meta">{scenarios[r.scenario]} · {r.guarded?'Guarded':'Baseline'} · {r.model||'Rules'} · {r.tokens??'Unknown'} tokens</div>
      {mismatch&&<small className="difference">Showing an earlier configuration</small>}
      <div className="outcomes">
        <Dial value={r.matches} total={1000}/>
        <div className="stats-grid">
          <Stat label="Matched" value={r.matches} icon={CheckCheck}/><Stat label="Runtime" value={<>{r.ms}<small> ms</small></>} icon={Clock3}/>
          <Stat label="Corrupt" value={r.corrupt}/><Stat label="Missing" value={r.missing}/><Stat label="Retries" value={r.retries}/>
        </div>
      </div>
      <div className="row cap">Batch timeline<small>{batch&&batch!=='issues'?<button onClick={()=>set('')}>Clear batch {pad(batch)} ×</button>:'Select a batch to filter the trace'}</small></div>
      <Track r={r} selected={batch} set={set}/>
      <div id="evidence">
        {fault?<details><summary><TriangleAlert/>Batch {pad(fault.batch)} · {fault.message}<ChevronDown/></summary>
          <div className="compare"><p>Expected <code>{JSON.stringify(fault.evidence.expected)}</code></p><p>Observed <code>{fault.evidence.observed?JSON.stringify(fault.evidence.observed):'No row'}</code></p></div>
        </details>:<p>{r.guarded?'All batches verified against the source.':'Baseline accepted writes without checking. Counts reflect the final audit.'}</p>}
      </div>
    </section>
    <Trace {...{r,batch,set}}/>
  </>
}

function Empty({title,children,icon:Icon=GitCompareArrows}){
  return <div className="empty">
    <svg aria-hidden="true" viewBox="0 0 600 180" preserveAspectRatio="none">{Array.from({length:25},(_,i)=>
      <path key={i} d={'M0 '+(30+i*4)+' C190 '+(150-i*6)+' 224 95 300 90 S450 '+(65+i*6)+' 600 '+(130-i*4)}/>
    )}</svg><span><Icon/></span><h4>{title}</h4><p>{children}</p>
  </div>
}
function Comparison({left,right,names=['Baseline','Guarded']}){
  return <div className="versus">{[left,right].map((r,i)=><div className="policy" key={i}>
    <div className="row"><b>{names[i]}</b><small>{r.status}</small></div>
    <strong><Count value={r.matches}/><small> / 1,000</small></strong>
    <div className="meter"><i style={{width:rate(r.matches,1000)}}/><meter min="0" max="1000" value={r.matches} aria-label={names[i]+' matches'}/></div>
    <div>{r.corrupt} corrupt · {r.missing} missing</div><small>{r.ms} ms · {r.tokens??'Unknown'} tokens</small>
  </div>)}</div>
}
function Replay({pair}){
  const [batch,pick]=useState(pair?.delta.first_fault||1)
  return <section className="card paired">
    <Title icon={GitCompareArrows} action={<span className="tiny">A / B</span>}>Policy comparison</Title>
    {!pair?<Empty title="One test, two policies">Run a replay to inspect how each policy handles the same records, batch by batch.</Empty>:<>
      <p>{scenarios[pair.config.scenario]} · {pair.delta.first_fault?'First fault in batch '+pad(pair.delta.first_fault):'No fault detected'}</p>
      <Comparison left={pair.baseline} right={pair.guarded}/>
      <div className="metric-row">
        <Stat label="Match change" value={signed(pair.delta.matches)}/>
        <Stat label="Corrupt avoided" value={pair.delta.avoided}/>
        <Stat label="Missing change" value={signed(pair.delta.additional_missing)}/>
        <Stat label="Time change" value={signed(pair.delta.latency_ms)+' ms'}/>
      </div>
      <div className="cap">Inspect batch</div>
      <BatchPicker selected={[batch]} onSelect={pick}/>
      <div className="duel" key={batch}>{[pair.baseline,pair.guarded].map(r=>{
        const steps=r.events.filter(e=>e.batch===batch)
        return <div key={String(r.guarded)}><b>{r.guarded?'Guarded':'Baseline'}</b>{steps.map((e,i)=><p key={i} className={e.kind}>{e.message}</p>)}{!steps.length&&<p>Stopped before this batch.</p>}</div>
      })}</div>
      <small>One paired observation, baseline first. Timings exclude the final audit.</small>
    </>}
  </section>
}
function Scale({values,total}){
  return <div className="scale">{values.map((v,i)=><div key={i}><i style={{width:total?rate(v,total):0}}/><span>{rate(v,total)}</span></div>)}</div>
}
function Benchmark({suite,setSuite,result,run,busy}){
  const {scenarios:cases,batches:positions}=suite
  const total=cases.length*positions.length
  function toggle(field,k){
    const prev=suite[field]
    setSuite({...suite,[field]:prev.includes(k)?prev.filter(i=>i!==k):[...prev,k]})
  }
  const selected=result?.selection
  const group=selected?.scenarios||[]
  const n=selected?.batches.length||0
  const count=n*group.length,clean=group.includes('clean')?n:0
  const metrics=[['completed','Completed',count],['detected','Faults detected',count-clean],['recovered','Recovered',count-clean],['paused','Paused',count],['false_alarms','False alarms',clean],['corrupt','Corrupt rows'],['missing','Missing rows'],['mean_ms','Mean time (ms)'],['tokens','Model tokens']]
  return <div className="layout">
    <section className="card bench-setup">
      <Title icon={Layers} action={<button className="icon" aria-label="Reset suite" onClick={()=>setSuite(allCases)}><RotateCcw/></button>}>Test suite</Title>
      <div className="cap">Scenarios</div>
      {Object.entries(scenarios).map(([k,name])=><label className="check" key={k}><input type="checkbox" checked={cases.includes(k)} onChange={()=>toggle('scenarios',k)}/>{name}</label>)}
      <div className="row cap">Batch positions<button onClick={()=>setSuite({...suite,batches:positions.length===10?[]:batches})}>{positions.length===10?'Clear':'All'}</button></div>
      <BatchPicker selected={positions} onSelect={n=>toggle('batches',n)}/>
      <p>{cases.length} scenarios × {positions.length} positions × 2 policies</p>
      <Action id="compare" disabled={!total} busy={busy} onClick={run}>Benchmark {total*2} runs</Action>
      <small>Simulated records · built-in rules only</small>
    </section>
    <section id="bench-out" className="card">
      <Title icon={ChartNoAxesColumn} action={<span className="tiny">{result?count*2+' runs':'Ready'}</span>}>Benchmark results</Title>
      {!result?<Empty icon={ChartNoAxesColumn} title="Build your test suite">Choose where to inject faults, then compare outcomes and execution time across both policies.</Empty>:<>
        <p>{group.map(k=>scenarios[k]).join(' · ')}<br/>Batches {selected.batches.join(', ')}</p>
        <div className="legend"><span>Baseline</span><span>Guarded</span></div>
        <table id="results"><thead><tr><th>Metric</th><th>Rate</th><th>Baseline</th><th>Guarded</th></tr></thead>
          <tbody>{metrics.map(([key,name,denom])=>{
            const values=result.scores.map(r=>r[key])
            return <tr key={key}><td>{name}{denom!==undefined&&<small> / {denom}</small>}</td>
              <td>{denom!==undefined&&<Scale values={values} total={denom}/>}</td>
              {values.map((val,i)=><td key={i}>{denom===0?'—':number(val)}</td>)}</tr>
          })}</tbody>
        </table>
        <small>Detection and recovery use fault cases only. False alarms use clean cases. Pauses can leave rows unwritten.</small>
      </>}
    </section>
  </div>
}
function HistoryView({runs,load,busy,restore,local}){
  const [q,query]=useState(''),[status,filter]=useState(''),[order,sort]=useState('recent'),[ids,mark]=useState([])
  const comparison=useRef(null)
  const list=runs.filter(r=>(!status||r.status===status)&&
    [runId(r),scenarios[r.scenario],r.status,r.guarded?'guarded':'baseline',r.model||'rules'].join(' ').toLowerCase().includes(q.toLowerCase()))
  if(order!=='recent')list.sort((a,b)=>order==='slow'?b.ms-a.ms:a.matches-b.matches)
  const picked=ids.map(id=>runs.find(r=>r.id===id)).filter(Boolean)
  function select(id){
    const keys=picked.map(r=>r.id)
    const next=keys.includes(id)?keys.filter(k=>k!==id):[...keys.slice(-1),id]
    mark(next)
    if(next.length===2)requestAnimationFrame(()=>reveal(comparison.current))
  }
  return <div className="history">
    <div className="card archive">
      <Title icon={ClockHistory} action={<div className="actions"><button className="icon" aria-label="Refresh runs" disabled={busy} onClick={load}><RefreshCw/></button><Export name="history" data={list.length?list:null} label="Export filtered"/></div>}>Saved runs</Title>
      <div className="tools-row"><div className="search-box"><Search/><input type="search" placeholder="Search run, scenario or policy" value={q} onChange={e=>query(e.target.value)} aria-label="Search history"/></div>
        <select aria-label="Status" value={status} onChange={e=>filter(e.target.value)}><option value="">All statuses</option>{[...new Set(runs.map(r=>r.status))].map(s=><option key={s}>{s}</option>)}</select>
        <select value={order} aria-label="Sort" onChange={e=>sort(e.target.value)}><option value="recent">Newest first</option><option value="slow">Slowest first</option><option value="few">Fewest matches</option></select>
      </div>
      <div className="row"><small>{list.length} of {runs.length} recent runs</small><small>{picked.length===2?<button onClick={()=>mark([])}>Clear comparison ×</button>:'Select two runs to compare · '+picked.length+'/2'}</small></div>
      {picked.length===2&&<div className="anchor" ref={comparison}><Comparison left={picked[0]} right={picked[1]} names={picked.map(runId)}/></div>}
      {list.length?<div className="run-stack">{list.map(r=>
        <div key={r.id} className="history-line" style={{'--tone':r.matches===1000?'var(--mint)':'var(--orange)'}}>
          <input type="checkbox" aria-label={'Compare '+runId(r)} checked={ids.includes(r.id)} onChange={()=>select(r.id)}/>
          <button className="inspect" onClick={()=>restore(r,0)}>
            <code>#{pad(r.id,4)}</code><span>{scenarios[r.scenario]}<small>{r.guarded?'Guarded':'Baseline'} · {r.model||'Rules'}</small></span>
            <span className="mini-track" aria-hidden="true">{batches.map(n=><i key={n} className={r.events.some(e=>e.batch===n&&e.kind==='fault')?'bad':r.events.some(e=>e.batch===n)?'ok':''}/>)}</span>
            <span className="status">{r.status}</span><span>{number(r.matches)} / 1,000<small>{r.ms} ms</small></span><ChevronRight/>
          </button>
          <button aria-label={'Replay '+runId(r)} title="Use settings in paired replay" className="icon" onClick={()=>restore(r,1)}><GitCompareArrows/></button>
        </div>
      )}</div>:<p>{runs.length?'No matching runs.':'Run a migration to save the first report.'}</p>}
    </div>
    {local.length>0&&<div className="card session-log"><Title icon={HardDrive} action={<Export name="session" data={local}/>}>This tab’s data checks</Title>
      <p>Summary only. Cleared on reload.</p>
      {local.map((entry,i)=><div className="row" key={i}><small>{new Date(entry.time).toLocaleTimeString()}</small><b>{entry.label}</b><span>{entry.matches} / {entry.total} matched · {entry.extra} extra</span></div>)}
    </div>}
  </div>
}

function FileInput({title,value,change,jsonOnly=false,placeholder}){
  const file=useRef(),seq=useRef(0)
  const [message,error]=useState(''),[drag,hover]=useState(false)
  async function read(f){
    if(!f)return
    const id=++seq.current
    if(f.size>maxSize)return error('File is over 2 MB.')
    try{
      const text=await f.text()
      if(id===seq.current){change(text);error('')}
    }catch{error('Could not read the file. Try pasting the text.')}
  }
  return <div className={'editor'+(drag?' drop':'')} onDragOver={e=>{e.preventDefault();hover(true)}} onDragLeave={()=>hover(false)} onDrop={e=>{e.preventDefault();hover(false);read(e.dataTransfer.files[0])}}>
    <div className="row"><b>{jsonOnly?<FileJson/>:<FileSpreadsheet/>}{title}</b>
      <input type="file" hidden ref={file} aria-label={'File for '+title} accept={jsonOnly?'.json':'.csv,.json'} onChange={e=>{read(e.target.files[0]);e.target.value=''}}/>
      <button className="quiet" onClick={()=>file.current.click()}><Upload/>Load file</button>
    </div>
    <textarea aria-label={title} spellCheck={false} autoComplete="off" value={value} placeholder={placeholder} onChange={e=>{seq.current++;error('');change(e.target.value)}}/>
    <Warning message={message}/>
  </div>
}
const samples=['id,plan,region\n001,Pro,West\n002,Basic,East\n003,Plus,North','id,plan,region\n001,Pro,East\n002,Basic,East\n004,Free,West','id,plan,region\n001,Pro,West\n002,Basic,East\n003,Plus,South']
const blankFiles={texts:['','',''],key:'id'}
function AuditReport({result,name}){
  const {report:r,output}=result
  const [selected,choose]=useState(new Set()),[filter,kind]=useState(''),[page,go]=useState(0)
  const rows=r.issues.filter(item=>!filter||item.kind===filter)
  function toggle(id){
    const copy=new Set(selected)
    if(copy.has(id))copy.delete(id);else copy.add(id)
    choose(copy)
  }
  return <section className="card report">
    <Title icon={ScanLine} action={<Export name="differences" label="Export differences" data={r}/>}>{name}</Title>
    <div className="metric-row">
      <Stat label="Matched" value={r.matched+' / '+r.total}/>
      <Stat label="Changed" value={r.changed}/><Stat label="Missing" value={r.missing}/><Stat label="Extra" value={r.extra}/>
    </div>
    {r.issues.length?<><div className="tools-row">
      <select aria-label="Difference type" value={filter} onChange={e=>{kind(e.target.value);go(0)}}>
        <option value="">All differences</option><option value="changed">Changed</option><option value="missing">Missing</option><option value="extra">Extra</option>
      </select>
      <button className="quiet" onClick={()=>choose(new Set(r.issues.map(row=>row.id)))}>Select all {r.issues.length}</button>
      <button className="quiet" onClick={()=>choose(new Set())}>Clear</button>
    </div>
    <p>Choose rows to repair in an exported copy. Replace changed rows, restore missing rows or remove extras. Your original files stay unchanged.</p>
    {rows.slice(page*10,page*10+10).map(item=><div className="issue-line" key={item.id}>
      <label className="check"><input type="checkbox" checked={selected.has(item.id)} onChange={()=>toggle(item.id)}/><code>{item.id}</code><span className="tag">{item.kind}</span></label>
      {item.fields?<div>{item.fields.map(k=><div className="fields" key={k}><b>{k}</b>
        <code>{Object.hasOwn(item.observed,k)?JSON.stringify(item.observed[k]):'Absent'}</code><ArrowRight/>
        <code>{Object.hasOwn(item.expected,k)?JSON.stringify(item.expected[k]):'Absent'}</code>
      </div>)}</div>:<code>{JSON.stringify(item.expected||item.observed)}</code>}
    </div>)}
    {!rows.length&&<p>No differences of this type.</p>}
    {rows.length>10&&<div className="row"><button className="quiet" disabled={!page} onClick={()=>go(page-1)}>Previous</button><small>{page+1} / {Math.ceil(rows.length/10)}</small><button className="quiet" disabled={(page+1)*10>=rows.length} onClick={()=>go(page+1)}>Next</button></div>}
    <div className="repair-actions">
      <small aria-live="polite">{selected.size} selected · {r.issues.length-selected.size} differences will remain</small>
      <button className="primary" disabled={!selected.size} onClick={()=>download('repaired',repairedRows(output,r.issues,selected))}><Download/>Export repaired JSON</button>
    </div>
    </>:<p className="good">Every source record matches. No extra rows found.</p>}
  </section>
}
function DataCheck({replay,files,change,log,swap}){
  const [error,fail]=useState(''),[result,set]=useState(null),[choice,pick]=useState(0)
  const target=useRef(null)
  const titles=replay?['Source','Output A','Output B']:['Source','Agent output']
  function edit(next){change(next);fail('');set(null)}
  function check(){
    try{
      const inputs=titles.map((title,i)=>{
        try{return parseRows(files.texts[i],files.key)}catch(e){throw Error(title+' · '+e.message)}
      })
      const results=inputs.slice(1).map(output=>({output,report:compareRows(inputs[0],output)}))
      results.forEach(({report},i)=>log({label:titles[i+1],total:report.total,matches:report.matched,extra:report.extra}))
      fail('');pick(0);set(results)
      requestAnimationFrame(()=>reveal(target.current))
    }catch(e){fail(e.message);set(null)}
  }
  return <>
    <section className="card audit">
      <Title icon={HardDrive} action={<div className="actions"><button className="quiet" onClick={()=>edit({texts:samples,key:'id'})}><FlaskConical/>Load example</button><button className="icon" title="Clear all three inputs" aria-label="Clear all inputs" onClick={()=>edit(blankFiles)}><Trash2/></button></div>}>Check your data</Title>
      <p>Drop files or paste CSV with headers or JSON arrays. Use a unique key in each row. Up to 1,000 flat records and 2 MB per input. CSV values are text. JSON types must match.</p>
      <div className={'edit-grid'+(replay?' three':'')}>{titles.map((title,i)=>
        <FileInput key={i} title={title} value={files.texts[i]} placeholder={samples[i]} change={value=>edit({...files,texts:files.texts.map((s,j)=>j===i?value:s)})}/>
      )}</div>
      <div className="file-bottom">
        <label>Key field<input value={files.key} onChange={e=>edit({...files,key:e.target.value})}/></label>
        <small><ShieldCheck/>Runs in this tab. Files stay on your device.</small>
        <Action onClick={check}>{replay?'Compare outputs':'Check records'}</Action>
      </div>
      <Warning message={error}/>
      <button className="text-btn" onClick={swap}>{replay?'Use source and A in migration lab':'Compare a second output in replay'}<ArrowUpRight/></button>
    </section>
    <div ref={target} className="anchor">{result&&<>
      {replay&&<div className="card local-vs">
        <Title icon={Columns2}>Matched source rows</Title>
        <div className="versus">{result.map(({report:r},i)=><button key={i} className="policy" aria-pressed={choice===i} onClick={()=>pick(i)}>
          <b>{titles[i+1]}</b><strong>{rate(r.matched,r.total)}</strong><div>{r.changed} changed · {r.missing} missing · {r.extra} extra</div><small>Inspect differences ↓</small>
        </button>)}</div>
      </div>}
      {result.map((report,i)=><div hidden={choice!==i} key={i} className="audit-output"><AuditReport name={titles[i+1]} result={report}/></div>)}
    </>}</div>
  </>
}
const recordExample=[{id:'501',city:'Chennai',plan:'Pro'},{id:'501',city:'Pune',region:'West'}].map(r=>JSON.stringify(r,null,2))
function Verify({api,task,busy,bulk}){
  const [texts,edit]=useState(recordExample),[report,set]=useState(null),[error,fail]=useState('')
  const target=useRef(),version=useRef(0)
  function replace(next){version.current++;edit(next);set(null);fail('')}
  function check(){
    const id=version.current
    let input
    try{
      input=texts.map((s,i)=>{
        try{return parseObject(s)}catch(e){throw Error((i?'Observed':'Expected')+' · '+e.message)}
      })
      if(new Blob([JSON.stringify({expected:input[0],observed:input[1]})]).size>maxSize)throw Error('Combined request exceeds 2 MB.')
    }catch(e){fail(e.message);return}
    task(async()=>{
      const verdict=await api('verify',{expected:input[0],observed:input[1]})
      if(version.current!==id)return
      set(verdict)
      requestAnimationFrame(()=>reveal(target.current))
    })
  }
  return <>
    <section className="card verify">
      <Title icon={Code2} action={<div className="actions"><button className="quiet" onClick={()=>replace(recordExample)}><RotateCcw/>Example</button><button className="icon" aria-label="Clear JSON" onClick={()=>replace(['',''])}><Trash2/></button></div>}>JSON comparison</Title>
      <p>Use flat JSON objects with up to 256 string fields. Verification sends both records to this server. Only field names appear in the report.</p>
      <div className="edit-grid">{['Expected','Observed'].map((name,i)=><FileInput key={name} title={name} value={texts[i]} jsonOnly placeholder="{}" change={value=>replace(texts.map((s,j)=>j===i?value:s))}/>)}</div>
      <Warning message={error}/>
      <div className="file-bottom"><button className="quiet" onClick={()=>replace([...texts].reverse())}><GitCompareArrows/>Swap</button>
        <button className="text-btn" onClick={bulk}>Check multiple rows <ArrowUpRight/></button>
        <Action busy={busy} onClick={check}>Verify fields</Action>
      </div>
    </section>
    <div ref={target} className="anchor">{report&&<section className="card verdict">
      <Title icon={report.verified?CheckCircle2:TriangleAlert} action={<Export name="verdict" data={report}/>}>{report.verified?'All fields match':'Differences found'}</Title>
      {!report.verified&&<><div className="verdict-grid">{['changed','missing','unexpected'].map(k=><div key={k}><small>{k}</small><strong>{report[k].length}</strong>
        {report[k].map(field=><code key={field}>{JSON.stringify(field)}</code>)}</div>)}</div>
        <div className="actions"><button className="quiet" onClick={()=>download('expected',parseObject(texts[0]))}><Download/>Download expected JSON</button></div></>}
      <details><summary>API response <ChevronDown/></summary><pre className={report.verified?'good':'warn'}>{JSON.stringify(report,null,2)}</pre></details>
    </section>}</div>
  </>
}

const defaults={scenario:'swap',fault_batch:6,guarded:true,model:null}
const allCases={scenarios:Object.keys(scenarios),batches}
export function Workspace({tab,run,runs,health,api,task,busy,error,load,open,save,show,shortcut}){
  const [config,setConfig]=useState(defaults),[pair,setPair]=useState(null)
  const [suite,setSuite]=useState(allCases),[benchmark,score]=useState(null)
  const [files,setFiles]=useState(blankFiles),[custom,mode]=useState(false),[local,remember]=useState([])
  const out=useRef(),studio=useRef()
  const [intent,send]=useState(null)
  useEffect(()=>{
    if(shortcut?.action==='files')mode(true)
    if(shortcut?.action==='simulation')mode(false)
    if(shortcut?.action==='connect')send(shortcut)
  },[shortcut])
  useEffect(()=>{if(tab!==5)send(null)},[tab])
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){entry.target.classList.add('entered');observer.disconnect()}
    },{rootMargin:'0px 0px -12%'})
    observer.observe(studio.current)
    return ()=>observer.disconnect()
  },[])
  const replay=tab===1
  const guarded=replay||config.guarded
  const current={...config,guarded,model:guarded&&config.scenario!=='clean'?config.model?.trim()||null:null}
  const [first,last,subtitle]=titles[tab]
  function log(summary){remember(prev=>[{...summary,time:new Date().toISOString()},...prev].slice(0,20))}
  function restore(r,destination){
    show(r);mode(false);setPair(null)
    setConfig({scenario:r.scenario,guarded:r.guarded,fault_batch:r.fault_batch,model:r.model||null})
    open(destination)
  }
  function submit(e){
    e.preventDefault()
    const destination=out.current
    task(async()=>{
      if(replay)setPair(await api('replay',current))
      else save(await api('runs',current))
      if(innerWidth<850)requestAnimationFrame(()=>reveal(destination))
    })
  }
  function compare(){
    const destination=document.getElementById('bench-out')
    task(async()=>{
      const scores=await api('benchmark',suite)
      if(scores.some(row=>row.total!==suite.scenarios.length*suite.batches.length))
        throw Error('This server only supports the full suite. Use the updated full-stack preview for custom benchmarks.')
      score({selection:suite,scores})
      if(innerWidth<850)requestAnimationFrame(()=>reveal(destination))
    })
  }
  const report=tab===2?benchmark:replay?pair:run
  return <div ref={studio} className="studio" data-page={tab}>
    <header className="desk-title" key={"header"+tab}>
      <Ribbon tab={tab}/>
      <div><h2>{first} <em>{last}</em></h2><p>{subtitle}</p></div>
      <div className="service"><span className="micro"><i className={'light'+(health?' on':'')}/>{health?.storage||'Connecting'}{health?.redis?' + Redis':''}</span>
        {health?.docs&&<a href="/docs" target="_blank" rel="noreferrer">API docs <ArrowUpRight/></a>}
      </div>
    </header>
    {error&&<div role="alert" className="alert">{error}<button onClick={()=>task(load)}>Refresh data</button></div>}
    {busy&&<div className="working" role="status" aria-label="Request in progress"/>}
    <div className="surface" key={"body"+tab}>
      {tab<2&&<>
        <div className="mode-row">
          <Toggle items={[[false,FlaskConical,'Simulation'],[true,Upload,'Your data']]} value={custom} onChange={mode} label="Input source"/>
          {custom?<small className="local-tag"><HardDrive/>Browser only</small>:<Export name={replay?'replay':'migration'} data={report} label="Export report"/>}
        </div>
        {custom?<DataCheck {...{replay,files,log}} change={setFiles} swap={()=>open(replay?0:1)}/>:<div className="layout">
          <Simulator {...{replay,config,setConfig,busy}} onSubmit={submit} onCompare={()=>open(replay?0:1)}/>
          <div ref={out} id="out" className="anchor">
            {replay?<Replay key={pair?JSON.stringify(pair.config)+pair.guarded.ms:'empty'} pair={pair}/>:run?<Overview key={run.id} r={run} config={current}/>:<div className="card"><p>{error?'Report unavailable':'Loading latest run…'}</p></div>}
          </div>
        </div>}
      </>}
      {tab===2&&<><div className="mode-row"><small>Baseline vs. guarded</small><Export name="benchmark" data={benchmark} label="Export report"/></div><Benchmark {...{suite,setSuite,busy}} result={benchmark} run={compare}/></>}
      {tab===3&&<HistoryView {...{runs,restore,busy,local}} load={()=>task(load)}/>}
      {tab===5&&<LiveAgents api={api} intent={intent}/>}
    </div>
    <div className="surface" hidden={tab!==4}><Verify {...{api,task,busy}} bulk={()=>{mode(true);open(0)}}/></div>
  </div>
}

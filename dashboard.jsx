import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowDown,ArrowUp,ArrowUpRight,ChevronRight,Pause,Play,MoveHorizontal,Menu,X} from 'lucide-react'
import {makeShield} from './art'
import {animateTools,bodies} from './orbits'
import serif from '@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2'
import grotesk from '@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2'
import compact from '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-italic.woff2'
import mono from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2'
import accounts from './accounts.css'
import {Gate,Account,members,scopedFetch} from './accounts'
import styles from './theme.css'
import studio from './studio.css'
import live from './live.css'
import {Workspace} from './studio'
import {Finder} from './review'

// Keep the typography self-contained even when the dashboard is served offline.
for(const [family,bytes,options] of [
 ['Instrument',serif,{style:'italic'}],
 ['InterTight',grotesk,{weight:'100 900'}],
 ['Barlow',compact,{weight:'600',style:'italic'}],
 ['Plex',mono,{}]
])document.fonts.add(new FontFace(family,bytes,options))
const sheet=document.createElement('style')
sheet.textContent=styles+studio+live+accounts
document.head.append(sheet)
const tabs=['Migration lab','Paired replay','Benchmark','History','Verify']
const hashes=['lab','replay','benchmark','history','verify','agents']
const phases=[
  ['Protect','Check every batch against the source.'],
  ['Detect','Find mismatched fields before committing a batch.'],
  ['Recover','Roll back, retry and verify the corrected records.']
]
const pad=(n,digits=2)=>String(n).padStart(digits,'0')
const number=n=>n.toLocaleString('en-US')
async function api(path,data){
 const r=await scopedFetch('/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 if(!r.ok){
   if(r.status===429)throw Error('Request limit reached. Retry in '+(r.headers.get('Retry-After')||60)+' seconds.')
   if(r.status===401||r.redirected)throw Error('Session expired. Reload to sign in again.')
   const detail=await r.json().catch(()=>null)
   throw Error(typeof detail?.detail==='string'?detail.detail:'Request failed ('+r.status+'). Check service availability.')
 }
 return r.json()
}

function Logo(){
 return <svg className="logo" viewBox="0 0 85 42" fill="none" stroke="currentColor" strokeWidth="3.45" aria-hidden="true"><path d="M2 38 21.5 4 41 38M78 13a17.7 17.7 0 1 0 1.85 9H62"/><path d="m37 14 6-10" strokeWidth="2"/></svg>
}
function Wordmark(){
 return <h1 aria-label="AgentGuard"><svg aria-hidden="true" viewBox="0 0 1320 278" preserveAspectRatio="none" fill="currentColor">
   <text x="23" y="210" textLength="539" lengthAdjust="spacingAndGlyphs" className="agent">Agent</text>
   <text x="585" y="210" textLength="737" lengthAdjust="spacingAndGlyphs" className="guard">Guard</text>
 </svg></h1>
}
function Opening({health,run,open,explore,error}){
 const [phase,setPhase]=useState(0), [paused,setPaused]=useState(()=>matchMedia('(prefers-reduced-motion:reduce)').matches),[menu,toggle]=useState(false)
 const art=useRef(null),layer=useRef(null),engine=useRef(null)
 useEffect(()=>{
   engine.current=makeShield(art.current,layer.current,setPaused)
   return ()=>engine.current?.destroy()
 },[])
 function select(i){
   setPhase(i)
   engine.current?.stage(i)
 }
 const visit=i=>{toggle(false);open(i)}
 const status=health?'System online':error?'API unavailable':'Connecting'
 return <div className={'opening phase-'+phase+(paused?' still':'')} id="top" tabIndex="-1" onKeyDown={e=>{if(e.key==='Escape')toggle(false)}}>
   <a href="#lab" className="skip" onClick={e=>{e.preventDefault();visit(0)}}>Skip to migration lab</a>
   <div className="field" aria-hidden="true"/>
   <div className="stage" ref={layer}>
     <div className="haze"/>
     <canvas ref={art} aria-hidden="true"/>
     <div className="flare" aria-hidden="true"><div className="spectrum"/><div className="glint"/><div className="glint other"/></div>
   </div>
   <div className="crosshairs" aria-hidden="true"><i/><i/><i/><i/></div>
   <header className="mast">
     <div className="signature"><Logo/><span className="micro online"><i className={'light'+(health?' on':'')}/>{status}</span></div>
     <div className="mast-links">
       <button className="condensed extra" onClick={()=>visit(3)}>Run history</button>
       <button className="condensed extra" onClick={()=>visit(2)}>Benchmark</button>
       <button className="condensed launch" onClick={()=>visit(0)}>Open lab <ArrowUpRight/></button>
       <button className="menu" aria-expanded={menu} aria-label={menu?'Close menu':'Open menu'} onClick={()=>toggle(!menu)}>{menu?<X/>:<Menu/>}</button>
     </div>
     {menu&&<div className="dropdown">{tabs.map((name,i)=><button key={name} onClick={()=>visit(i)}>{name}<ArrowUpRight/></button>)}</div>}
   </header>
   <div className="scenes">
     <div className="micro intro">Self-healing<br/>AI infrastructure</div>
     <div className="phase-select" role="group" aria-label="Shield demonstration">
      {phases.map(([name,description],i)=><button key={name} aria-pressed={phase===i} onClick={()=>select(i)} aria-label={name+'. '+description}>
         <span className="micro">{pad(i+1)}</span><i/>{name}</button>)}
     </div>
     <p className="description" key={phase} aria-live="polite">{phases[phase][1]}</p>
   </div>
   <button className="run-preview" onClick={()=>visit(0)} title="View current run">
     <span className="micro">{run?.id?'Run / '+pad(run.id,4):run?'Sample run':'Migration lab'}</span>
     <strong>{run?.status||status}</strong>
     {run&&<><span className="micro">{number(run.matches)} / 1,000<br/>Records matched</span>
     <span className="barcode" aria-hidden="true">{Array.from({length:36},(_,i)=><i key={i} style={{height:(i<Math.round(36*run.matches/1000)?100:34)+'%'}}/>)}</span></>}
   </button>
   <div className="lower">
     <div className="motion">
       <button className="round" aria-label={paused?'Resume animation':'Pause animation'} aria-pressed={paused} onClick={()=>engine.current?.pause(!paused)}>{paused?<Play/>:<Pause/>}</button>
       <span className="micro hint"><MoveHorizontal/> Drag to rotate</span>
     </div>
     <button className="scroll micro" onClick={()=>{toggle(false);explore(0)}}>Scroll to lab <span className="round"><ArrowDown/></span></button>
   </div>
   <Wordmark/>
 </div>
}
function ToolScene({tab,open,select}){
 const root=useRef(null),driver=useRef(null)
 const [paused,pause]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
 useEffect(()=>{
   const pref=matchMedia('(prefers-reduced-motion: reduce)')
   const update=()=>pause(pref.matches)
   pref.addEventListener('change',update)
   driver.current=animateTools(root.current)
   return ()=>{pref.removeEventListener('change',update);driver.current.destroy()}
 },[])
 useEffect(()=>{driver.current?.pause(paused)},[paused])
 useEffect(()=>{driver.current?.enter()},[tab])
 const word=['MIGRATE','REPLAY','BENCHMARK','HISTORY','VERIFY'][tab]
 return <section className={'tools-scene'+(paused?' frozen':'')} ref={root} aria-label="Explore AgentGuard tools">
   <div className="orbit-frame" aria-hidden="true">
     {bodies.map(([name,,,,,,,front])=><canvas key={name} className={front?'near':'far'}/>)}
     <div className="orbit-headline" key={word}>
       <div className="shutters">{Array.from({length:10},(_,i)=><i key={i}/>)}</div>
       <svg viewBox="0 0 1200 214" preserveAspectRatio="none">
         <text x="61" y="194" textLength="1078" lengthAdjust="spacingAndGlyphs" fontSize={tab===2?198:233}>{word}</text>
       </svg>
     </div>
   </div>
   <div className="orbit-actions">
     <div className="orbit-step">
       <button aria-label="Previous tool" onClick={()=>select((tab+4)%5)}><ChevronRight/></button>
       <span className="micro">{pad(tab+1)} / 05</span>
       <button aria-label="Next tool" onClick={()=>select((tab+1)%5)}><ChevronRight/></button>
     </div>
     <button className="orbit-enter condensed" onClick={()=>open(tab)} aria-live="polite">Open {tabs[tab]} <span className="round"><ArrowDown/></span></button>
     <button className="round orbit-motion" aria-label={paused?'Resume tool animation':'Pause tool animation'} aria-pressed={paused} onClick={()=>pause(!paused)}>{paused?<Play/>:<Pause/>}</button>
   </div>
 </section>
}
function App({profile}){
 const [shortcut,jump]=useState(null)
 const [tab,go]=useState(0),[runs,history]=useState([]),[run,show]=useState(),[health,online]=useState(),[busy,wait]=useState(false),[error,fail]=useState('')
 const desk=useRef(null),workspace=useRef(null)
 const active=useRef(false)
 async function task(fn){
   if(active.current)return
   active.current=true;wait(true);fail('')
   try{await fn()}catch(e){fail(e.message)}
   finally{active.current=false;wait(false)}
 }
 function scroll(target){
   target?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 }
 function open(i,write=true){
   go(Math.max(0,i))
   if(write&&window.location.hash!=='#'+(hashes[i]||'top'))window.history.pushState(null,'','#'+(hashes[i]||'top'))
   const target=i<0?document.getElementById('top'):desk.current
   target?.focus({preventScroll:true})
   scroll(target)
 }
 function explore(i,write=true){
   go(i)
   const hash='#tools/'+hashes[i]
   if(write&&location.hash!==hash)window.history.pushState(null,'',hash)
   scroll(workspace.current)
 }
 function navigate(i){
   if(i!==tab&&desk.current.getBoundingClientRect().top>innerHeight*.55)explore(i)
   else open(i)
 }
 async function load(){
   online(await api('health'))
   const list=await api('runs')
   history(list);show(list[0]||await api('preview'))
 }
 useEffect(()=>{
   task(load)
   const handle=()=>{
     const hash=location.hash.slice(1)
     if(hash.startsWith('tools/'))explore(Math.max(0,hashes.indexOf(hash.slice(6))),false)
     else open(hashes.indexOf(hash),false)
   }
   if(location.hash)handle()
   window.addEventListener('popstate',handle)
   return ()=>window.removeEventListener('popstate',handle)
 },[])
 return <>
   <Opening health={health} run={run} open={open} explore={explore} error={error}/>
   <main id="workspace" ref={workspace} tabIndex="-1">
    <div className="toolbar"><button className="home" aria-label="Back to AgentGuard" onClick={()=>open(-1)}><Logo/></button>
     <nav aria-label="AgentGuard workspace">{tabs.map((name,i)=><button key={name} aria-current={tab===i?'page':undefined} onClick={()=>navigate(i)}>{name}</button>)}</nav>
     <div className="nav-end">
       <Finder jump={(i,action)=>{jump({i,action});open(i)}}/>
       <button className="live-link" aria-current={tab===5?'page':undefined} onClick={()=>open(5)}><i/> Live agents</button>
       {profile&&<Account profile={profile}/>}
       <button className="round" aria-label="Return to top" onClick={()=>open(-1)}><ArrowUp/></button>
     </div>
    </div>
    <ToolScene tab={tab===5?0:tab} open={open} select={explore}/>
    <div className="desk" ref={desk} tabIndex="-1">

      <Workspace {...{tab,health,runs,run,busy,error,api,task,load,open,show,shortcut}}
        save={result=>{show(result);history(list=>[result,...list].slice(0,20))}}/>
    </div>
   </main>
 </>
}
createRoot(document.getElementById('root')).render(members?<Gate App={App} Logo={Logo}/>:<App/>)

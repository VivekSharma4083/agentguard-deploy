import React,{useState,useEffect,useRef} from 'react'
import {ArrowUpRight,Eye,EyeOff,Layers,Pause,Play,X,Check,LogOut,Plus,Copy} from 'lucide-react'
import {makeShield} from './art'

export const members=document.documentElement.hasAttribute('data-accounts')
let current=''
export async function scopedFetch(path,options={}){
 const response=await fetch(path,{...options,headers:{...options.headers,...(current?{'X-Workspace':current}:{})}})
 if(current&&[401,412].includes(response.status))location.reload()
 return response
}
async function auth(route,data){
 const r=await scopedFetch('/auth/'+route,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 const result=await r.json().catch(()=>null)
 if(r.status===429)throw Error('Please try again in '+(r.headers.get('retry-after')||60)+' seconds.')
 if(!r.ok||!result)throw Error(result?.detail||'Could not reach AgentGuard. Try again.')
 return result
}
function notifyTabs(){
 try{localStorage.setItem('guard-session-event',String(Date.now()))}catch{}
}
function reload(){
 notifyTabs()
 location.reload()
}
function Art({Logo}){
 const canvas=useRef(),frame=useRef(),engine=useRef()
 const [paused,pause]=useState(matchMedia('(prefers-reduced-motion:reduce)').matches)
 useEffect(()=>{
   engine.current=makeShield(canvas.current,frame.current,pause)
   return ()=>engine.current?.destroy()
 },[])
 return <div className="entry-art">
  <div className="stage" ref={frame} aria-hidden="true"><div className="haze"/><canvas ref={canvas}/></div>
  <div className="entry-brand"><Logo/>AgentGuard</div>
  <button className="round" aria-label={paused?'Play animation':'Pause animation'} onClick={()=>engine.current?.pause(!paused)}>{paused?<Play/>:<Pause/>}</button>
  <div className="entry-copy"><div className="micro"><i className="light on"/> Live agent monitoring</div>Catch the error.<br/><em>Keep the run.</em></div>
 </div>
}
export function Gate({App,Logo}){
 const [profile,set]=useState(),[mode,choose]=useState('signup'),[error,fail]=useState(''),[busy,lock]=useState(false),[show,reveal]=useState(false)
 const signup=mode==='signup',reset=mode==='reset'
 useEffect(()=>{
  function sync(e){if(e.key==='guard-session-event'||e.persisted)location.reload()}
  window.addEventListener('storage',sync)
  window.addEventListener('pageshow',sync)
  auth('session').then(user=>{
   current=user.workspace||''
   if(current&&!location.hash)window.history.replaceState(null,'','#agents')
   set(user)
  }).catch(e=>fail(e.message))
  return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('pageshow',sync)}
 },[])
 function change(m){fail('');choose(m);reveal(false)}
 async function enter(e){
   e.preventDefault()
   if(busy)return
   const data=Object.fromEntries(new FormData(e.currentTarget))
   lock(true);fail('')
   try{
    await auth(mode,data)
    const user=await auth('session')
    if(!user.username)throw Error('Allow cookies for this site to stay signed in.')
    current=user.workspace
    window.history.replaceState(null,'','#agents')
    notifyTabs()
    set(user)
   }catch(e){fail(e.message);lock(false)}
 }
 if(profile?.username)return <App profile={profile}/>
 return <main className="entry">
   <Art Logo={Logo}/>
   <div className="entry-pane">
    {!profile?<div role="status">{error?<button onClick={()=>location.reload()}>Connection failed · Retry</button>:'Opening AgentGuard…'}</div>:
    <form key={mode} onSubmit={enter} className="member-form">
     <div className="micro">AgentGuard / {signup?'Get started':reset?'Recovery':'Sign in'}</div>
     <h1>{signup?'Create account':reset?'Reset password':'Welcome back'}</h1>
     <p>{signup?'Start in a private workspace. Test a recovery in your browser or connect a Python or Node.js agent.':reset?'Use the single-use code you saved in account settings.':'Sign in to your workspaces and live agent feed.'}</p>
     <label>Username<input required name="username" placeholder="e.g. maya_dev" autoComplete="username" minLength="3" maxLength="32" pattern="[a-zA-Z0-9_\-]{3,32}" title="Use 3 to 32 letters, numbers, hyphens or underscores."/></label>
     {reset&&<label>Recovery code<input required name="code" type="password" autoComplete="off" maxLength="100"/></label>}
     <label>{reset?'New password':'Password'}<span className="password-box">
      <input name="password" required minLength="15" maxLength="256" type={show?'text':'password'} placeholder="At least 15 characters" autoComplete={signup||reset?'new-password':'current-password'}/>
      <button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>reveal(!show)}>{show?<EyeOff/>:<Eye/>}</button>
     </span></label>
     {error&&<p role="alert">{error}</p>}
     <button className="entry-go" disabled={busy}>{busy?'One moment…':signup?'Create account':reset?'Reset and sign in':'Sign in'}<ArrowUpRight/></button>
     <div className="entry-switch">{signup?'Already have an account? ':reset?'Remember your password? ':'New here? '}<button type="button" onClick={()=>change(signup||reset?'login':'signup')}>{signup||reset?'Sign in':'Create account'}</button></div>
     {mode==='login'&&<button type="button" onClick={()=>change('reset')}>Use recovery code</button>}
     {location.hostname.endsWith('.trycloudflare.com')&&<small>Temporary preview · Use a unique password and test data only.</small>}
    </form>}
   </div>
 </main>
}
export function Account({profile}){
 const modal=useRef()
 const [error,fail]=useState(''),[busy,lock]=useState(false),[code,save]=useState(''),[copied,copy]=useState(false)
 async function send(route,data={}){
   lock(true);fail('')
   try{
    const r=await auth(route,data)
    if(r.code){save(r.code);copy(false)}
    else reload()
   }catch(e){fail(e.message)}
   finally{lock(false)}
 }
 const active=profile.spaces.find(s=>s.id===profile.workspace)
 return <>
  <button className="account-trigger" title={active.name} aria-label="Account and workspaces" onClick={()=>modal.current.showModal()}><Layers/><span>{active.name}</span></button>
  <dialog className="account-modal" ref={modal} aria-label="Account and workspaces" onClose={()=>{save('');fail('')}}>
   <div className="member-form">
    <div className="acct-line"><strong>@{profile.username}</strong><button aria-label="Close" onClick={()=>modal.current.close()}><X/></button></div>
    <h2>Workspaces</h2>
    <div className="space-list">{profile.spaces.map(s=><button key={s.id} disabled={busy||s.id===active.id} onClick={()=>send('switch/'+s.id)}><Layers/>{s.name}{s.id===active.id&&<Check/>}</button>)}</div>
    <form className="acct-line" onSubmit={e=>{e.preventDefault();send('workspaces',{name:e.target.elements.space.value.trim()})}}>
     <input aria-label="Workspace name" required name="space" placeholder="Workspace name" maxLength="32"/>
     <button disabled={busy}><Plus/>Create</button>
    </form>
    <p>Save a recovery code to reset your password. Generating a new code replaces the previous one.</p>
    {code?<div className="acct-line"><input readOnly aria-label="Recovery code" value={code} onFocus={e=>e.target.select()}/><button onClick={async()=>{try{await navigator.clipboard.writeText(code);copy(true)}catch{fail('Select the code and copy it manually.')}}}><Copy/>{copied?'Copied':'Copy'}</button></div>:<button disabled={busy} onClick={()=>send('recovery')}>Generate recovery code</button>}
    {error&&<p role="alert">{error}</p>}
    <button disabled={busy} className="entry-go" onClick={()=>send('logout')}><LogOut/>Sign out</button>
   </div>
  </dialog>
 </>
}

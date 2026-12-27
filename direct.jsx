import React,{useEffect,useRef,useState} from 'react'
import {Orbit,GitBranch,Users,Workflow,Webhook,Server,MessageSquare,Activity,ArrowRight,ArrowLeft,ShieldCheck,RotateCw,TriangleAlert,Play,Pause,CodeXml} from 'lucide-react'
import {scopedFetch} from './accounts'
import {Connected,Enable} from './monitor'

const options={
 openai:['OpenAI','Model or saved prompt',Orbit],
 langgraph:['LangGraph','Deployed graph',GitBranch],
 crewai:['CrewAI','AMP deployment',Users],
 n8n:['n8n','Production webhook',Workflow],
 executions:['Watch n8n','Existing workflow runs',Activity],
 chat:['Chat API','OpenAI-compatible',MessageSquare],
 webhook:['Webhook','HTTPS · JSON or text',Webhook],
 local:['Workspace model','Server configured',Server],
 router:['Ticket router','Built in · No key needed',Activity]
}
const rules={present:'Has an answer',equals:'Matches exactly',contains:'Contains text',json:'Is a JSON object',field:'JSON field matches'}
const title={started:'Calling agent',retry:'Failed check',passed:'Passed',recovered:'Recovered',blocked:'Blocked',error:'Stopped'}
const ticket='I cannot access my account\nI noticed a duplicate invoice payment and need a refund. I was charged twice on my card.'
function defaults(provider){
 const router=provider==='router'
 return {endpoint:'',token:'',model:provider==='openai'?'gpt-4.1-mini':provider==='langgraph'?'agent':'',
  task:router?ticket:'',rule:router?'equals':'present',target:router?'Billing':'',path:'',correction:'',
  repeatable:router,auth:'bearer',input_name:({langgraph:'messages',crewai:'topic',n8n:'chatInput'})[provider]||'input',
  output_name:''}
}

async function stream(id,body,receive,signal){
 const response=await scopedFetch('/live/agents/'+id+'/test',{method:'POST',signal,
   headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!response.ok){
   const e=await response.json().catch(()=>null)
   throw Error(response.status===429?'Test limit reached. Wait a minute and retry.':e?.detail||'Could not start the test.')
 }
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer='',last
 for(;;){
   const part=await reader.read()
   if(part.done)break
   buffer+=part.value
   const lines=buffer.split('\n')
   buffer=lines.pop()
   for(const line of lines)if(line.trim()){
     last=JSON.parse(line)
     receive(last)
   }
 }
 if(!['blocked','passed','recovered','error'].includes(last?.phase))throw Error('Connection lost. Check Activity before running again.')
}

function Attempts({events,provider,running,reset,showReview,pause,paused}){
 const latest=events.at(-1),router=provider==='router'
 const good=['recovered','passed'].includes(latest?.phase)
 return <section className="test-result" aria-live="polite">
  <div className={'test-banner '+(running?'checking':good?'good':'bad')}>
   <span>{running?<RotateCw className="rotating"/>:good?<ShieldCheck/>:<TriangleAlert/>}</span>
   <div><small>{options[provider][0]} · {running?'Live':'Finished'}</small>
    <h3>{running?(latest?.phase==='retry'?'Preparing recovery':latest?'Checking attempt '+latest.attempt:'Connecting…'):title[latest?.phase]||'Stopped'}</h3></div>
  </div>
  <div className="test-timeline">{events.map((e,i)=>{
   if(e.phase==='started'&&events[i+1])return null
   return <article key={i} className={e.phase}>
    <i/>{e.attempt&&<small>ATTEMPT 0{e.attempt}</small>}
    <b>{title[e.phase]}</b>
    {router&&e.attempt&&<p>{e.attempt===1?'Classified the subject line.':'Read the full ticket and classified it again.'}</p>}
    {e.message&&<p>{e.message}</p>}
    {e.preview&&<pre>{e.preview}{e.truncated?' …':''}</pre>}
    {e.phase==='retry'&&<p><RotateCw/> {router?'Retry with the full ticket':'Retry with feedback about the failed rule'}</p>}
   </article>
  })}</div>
  {paused&&<p role="status">Pause requested. Remote work may still finish. Resume from Connections.</p>}
  {running?<button className="quiet" disabled={paused} onClick={pause}><Pause/>Pause agent</button>:
   <div className="test-buttons">
    <button className="quiet" onClick={reset}><ArrowLeft/>Edit test</button>
    {latest?.run&&<button className="primary" onClick={()=>showReview(latest.run)}>Review run <ArrowRight/></button>}
   </div>}
 </section>
}

export function Direct({api,advanced,existing,auto,local,cache,lock,select,refresh,review,monitoring,close,replace}){
 const [persist,enable]=useState(!!replace),[interval,chooseTime]=useState(existing?.monitor?.minutes||0)
 const [connected,receipt]=useState(null)
 const [provider,pick]=useState(existing?.provider||(auto?'router':''))
 const [agent,save]=useState(existing)
 const [name,rename]=useState(existing?.name||'')
 const [form,set]=useState((!auto&&cache.current.get(existing?.id))||defaults(provider))
 const [events,feed]=useState([]),[running,run]=useState(false),[error,fail]=useState(''),[paused,halt]=useState(false)
 const current=useRef(),root=useRef(),once=useRef(false)
 const [label,,Icon]=options[provider]||[]
 const router=provider==='router',localModel=provider==='local'
 const watch=provider==='executions',saving=(persist||watch)&&!auto
 const webhook=['n8n','webhook'].includes(provider)
 const usesURL=!router&&!localModel&&provider!=='openai'
 const retries=agent?.retries??1
 function change(field,value){set(f=>({...f,[field]:value}))}
 function field(key){return {value:form[key],onChange:e=>change(key,e.target.value)}}
 function top(){const el=root.current?.closest('dialog');if(el)el.scrollTop=0}
 function choose(key){
   enable(key==='executions');chooseTime(0)
   pick(key);set(defaults(key));rename(options[key]?.[0]+(key==='router'?'':' agent'));fail('');top()
 }
 useEffect(()=>{
   if(auto&&!once.current){once.current=true;start()}
   return ()=>current.current?.abort()
 },[])
 async function start(e){
   e?.preventDefault()
   if(current.current)return
   const ctrl=new AbortController()
   current.current=ctrl
   run(true);lock(true);feed([]);fail('');top()
   let saved=agent
   try{
     if(!saved){
       const settings={name:name.trim()||label,provider,retries:1}
       const created=await api('live/agents',settings)
       if(ctrl.signal.aborted)return
       saved={...settings,id:created.id}
       save(saved);select(saved.id);refresh()
     }
     if(saving){
       const spec={...form,task:watch?'Observe new executions':form.task,repeatable:!!retries&&form.repeatable}
       const result=await api('live/agents/'+saved.id+'/monitor',{action:'save',spec,
         minutes:!watch&&spec.repeatable?interval:0})
       cache.current.delete(saved.id)
       set(defaults(provider))
       receipt({...saved,monitor:result.monitor,token:result.key})
       return
     }
     if(!auto)cache.current.set(saved.id,form)
     await stream(saved.id,{...form,repeatable:!!retries&&form.repeatable},event=>{
       feed(log=>[...log,event])
       refresh()
     },ctrl.signal)
   }catch(err){
     if(!ctrl.signal.aborted)fail(err.message||'Could not test the agent.')
   }finally{
     current.current=null
     run(false);lock(false);refresh()
   }
 }
 async function pause(){
   if(!agent)return
   try{await api('live/agents/'+agent.id,{action:'pause'});halt(true);refresh()}
   catch(e){fail(e.message)}
 }
 const result=running||events.length>0
 if(connected)return <Connected agent={connected} token={connected.token} close={close}/>
 return <div ref={root} className="no-code">
  {!provider?<>
   <p>Run a test or keep monitoring on the server. To observe an existing n8n workflow without editing it, choose Watch n8n.</p>
   <div className="kit-grid" role="group" aria-label="Dashboard connections">
    {Object.entries(options).filter(([key])=>(key!=='local'||local)&&(key!=='executions'||monitoring)).map(([key,[name,desc,Mark]])=>
     <button type="button" key={key} onClick={()=>choose(key)}><Mark/><span>{name}<small>{desc}</small></span></button>)}
   </div>
   <button className="quiet" onClick={advanced}><CodeXml/>Use SDK or workflow file</button>
  </>:saving&&running?<p role="status">Saving encrypted settings…</p>:result?<Attempts {...{events,provider,running,paused,pause}} showReview={review} reset={()=>{feed([]);fail('');top()}}/>:
  <form onSubmit={start} autoComplete="off">
   <div className="direct-title"><Icon/><b>{label}</b>{!agent&&<button type="button" className="quiet" onClick={()=>choose('')}>Change</button>}</div>
   {!agent&&!router&&<label>Connection name<input required maxLength={72} value={name} onChange={e=>rename(e.target.value)}/></label>}
   {router&&<p>This classifier reads the first line, then uses the full ticket if the check fails. It never sees the expected answer.</p>}
   {watch&&<p>Enter your n8n site URL, workflow ID and an API key with execution list and read access. Grant execution retry access only for safe workflows. Enable execution history in n8n.</p>}
   {usesURL&&<label>{watch?'n8n site URL':webhook?'Production webhook URL':provider==='chat'?'Chat completions URL':'Deployment URL'}
    <input type="url" required maxLength={1600} placeholder={webhook?'https://…/webhook/…':provider==='chat'?'https://…/v1/chat/completions':'https://your-deployment…'} {...field('endpoint')}/></label>}
   {['langgraph','chat','openai','executions'].includes(provider)&&<label>{watch?'Workflow ID':provider==='langgraph'?'Assistant ID':provider==='chat'?'Model name':'Model or saved prompt ID'}
    <input required maxLength={128} {...field('model')}/></label>}
   {webhook&&<label>Authentication<select value={form.auth} onChange={e=>set({...form,auth:e.target.value,token:''})}>
    <option value="bearer">Bearer token</option><option value="api-key">X-API-Key</option><option value="none">None</option></select></label>}
   {!router&&!localModel&&form.auth!=='none'&&<label>{watch?'n8n API key':provider==='crewai'?'Crew bearer token':provider==='langgraph'?'LangSmith key (optional)':webhook?'Credential':provider==='chat'?'API key (optional)':'OpenAI API key'}
    <input type="password" maxLength={2048} autoComplete="off" required={!['langgraph','chat'].includes(provider)} placeholder="Paste the key only" {...field('token')}/></label>}
   {!watch&&<>{usesURL&&provider!=='chat'&&<details><summary>Input and output fields · {form.input_name} → {form.output_name||'Auto'}</summary>
     <label>Input field<input required pattern="[A-Za-z_][A-Za-z0-9_\-]*" maxLength={63} {...field('input_name')}/></label>
     <label>Output field<input maxLength={120} placeholder="Auto, or e.g. data.answer" {...field('output_name')}/></label>
     <p>Send one text input and read the reply. The agent must return its answer in the same request{provider==='crewai'?' or through the AMP status endpoint':''}.</p>
   </details>}
   <label>{router?'Ticket':'Test message'}<textarea required maxLength={6000} rows={3} placeholder="What should your agent do?" {...field('task')}/></label>
   <div className="test-pair">
    <label>Pass rule<select {...field('rule')}>{Object.entries(rules).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>
    {form.rule==='field'&&<label>JSON field<input required maxLength={120} placeholder="ticket.category" {...field('path')}/></label>}
    {['field','equals','contains'].includes(form.rule)&&<label>Expected value<input required maxLength={512} {...field('target')}/></label>}
   </div>
   {router&&<small>Possible routes include Billing, Access and Delivery.</small>}
   </>}
   {retries>0?<div className="retry-consent">
    <label><input type="checkbox" checked={form.repeatable} onChange={e=>change('repeatable',e.target.checked)}/>
    <span>{router?'Recover using the full ticket':"Safe to repeat · Allow automatic recovery"}</span></label>
    {watch?<small>One retry with the current workflow. Leave off if any step charges money, sends messages or makes a nonrepeatable change.</small>:!router&&<small>Only enable for read-only or repeatable work. Up to {retries} extra {retries===1?'call':'calls'} may incur charges.</small>}
    {form.repeatable&&!router&&!watch&&<label>Retry instruction (optional)<input {...field('correction')} maxLength={1200} placeholder="Return only the category, without explanation."/></label>}
   </div>:<p>Retries are off in the connection policy.</p>}
   {monitoring&&<Enable persist={persist||watch} enable={enable} safe={form.repeatable&&!!retries} interval={interval} choose={chooseTime} watch={watch} existing={agent?.monitor}/>}
   {!router&&!saving&&<small>AgentGuard forwards the message and credential to this endpoint. Only test agents you control. Details stay in this view’s memory. History saves verdicts, not answers.</small>}
   <button className="primary" disabled={paused||(!watch&&!form.task.trim())}><Play/>{saving?(agent?.monitor?'Replace monitoring settings':'Enable monitoring'):agent||router?'Run test':'Connect & run test'}<ArrowRight/></button>
   {agent&&!router&&<button className="quiet" type="button" onClick={()=>{cache.current.delete(agent.id);set(defaults(provider))}}>Clear details</button>}
  </form>}
  {error&&<p role="alert" className="alert">{error}</p>}
 </div>
}

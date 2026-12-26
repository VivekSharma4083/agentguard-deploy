// Generated entirely in the signed-in browser. No agent key or provider secret in the files.
export function configurePython(source,origin){
 const marker='DEFAULT_URL = None'
 if(!source.includes(marker))throw Error('Refresh the dashboard and try the download again.')
 return source.replace(marker,()=> 'DEFAULT_URL = '+JSON.stringify(origin))
}

export function n8nWorkflow(origin){
 const nodes=[],connections={}
 function node(name,type,typeVersion,x,parameters={},y=0){
  nodes.push({name,id:'agentguard-'+nodes.length,type:'n8n-nodes-base.'+type,typeVersion,
    position:[x*230,y],parameters})
  return name
 }
 function link(source,target,output=0){
  const from=connections[source]??={main:[]}
  from.main[output]=[{node:target,type:'main',index:0}]
 }
 function fields(name,x,value){
  return node(name,'set',3.4,x,{mode:'raw',jsonOutput:'={{ '+value+' }}',options:{}})
 }
 function send(name,x,body){
  return node(name,'httpRequest',4.2,x,{
   method:'POST',url:origin+'/agent/events',
   authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',
   sendBody:true,specifyBody:'json',jsonBody:'={{ '+body+' }}',
   options:{timeout:15000,redirect:{redirect:{followRedirects:false}}}
  })
 }
 function branch(name,x,action){
  const decision=node(name,'if',2.2,x,{conditions:{
   options:{caseSensitive:true,leftValue:'',typeValidation:'strict',version:2},
   conditions:[{id:'guard-'+action,leftValue:'={{ $json.action }}',rightValue:action,
    operator:{type:'string',operation:'equals'}}],combinator:'and'},options:{}})
  const stop=node('Stop · '+name,'stopAndError',1,x+1,{
   errorMessage:"={{ 'AgentGuard stopped this run: ' + ($json.reason || 'approval missing') }}"},230)
  link(decision,stop,1)
  return decision
 }
 const chain=[
  node('Test connection','manualTrigger',1,0),
  fields('Prepare check',1,"{ payload: $json, run: 'n8n-' + $execution.id + '-' + $runIndex + '-' + $itemIndex + '-' + $now.toMillis() }"),
  send('AgentGuard start',2,"{kind:'start',run:$json.run,step:'agent',attempt:1,label:'n8n / AI Agent',check:'validator',timeout:600,retry_safe:false}"),
  branch('Allowed to run',3,'execute'),
  fields('Agent input',4,"$('Prepare check').item.json.payload"),
  fields('Replace with your AI Agent',5,"{ output: 'Connected to AgentGuard' }"),
  node('Agent output','noOp',1,6),
  send('AgentGuard finish',7,"{kind:'finish',run:$('Prepare check').item.json.run,step:'agent',attempt:1,valid:typeof $json.output === 'string' && $json.output.trim().length > 0 && !$json.error}"),
  branch('Approved',8,'accept'),
  fields('Approved output',9,"$('Agent output').item.json")
 ]
 chain.slice(1).forEach((to,i)=>link(chain[i],to))
 node('Start here','stickyNote',1,1,{width:660,height:185,color:4,
  content:'## 1 · Connect AgentGuard\nChoose the same Header Auth credential in **AgentGuard start** and **AgentGuard finish**. Use Authorization and Bearer followed by a space and your agent key. Test with Execute workflow.'},-255)
 node('Your agent','stickyNote',1,4,{width:655,height:185,color:6,
  content:'## 2 · Swap the sample for your AI Agent\nConnect Agent input → your AI Agent → Agent output. Return one item per input with a nonblank output string. Keep item linking. Connect downstream actions to Approved output.'},-255)
 return {name:'AgentGuard · Check my AI agent',active:false,nodes,connections,settings:{executionOrder:'v1'}}
}

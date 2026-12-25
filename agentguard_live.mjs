// Node 20+. Use one instance per sequential run, in an agent process only.
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'

export class Blocked extends Error {}
const record=value=>value!=null && Object.getPrototypeOf(value)===Object.prototype &&
  Object.keys(value).length<=64 && Object.entries(value).every(([k,v])=>
    k.length && k.length<=80 && typeof v==='string' && v.length<=2048)

export class AgentGuard {
  #url
  #key
  constructor({url=process.env.AGENTGUARD_URL,key=process.env.AGENTGUARD_AGENT_KEY,runId=randomUUID()}={}){
    const ep=new URL(url)
    if(ep.username||ep.password||ep.pathname!=='/'||ep.search||ep.hash||
       !(ep.protocol==='https:'||(ep.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(ep.hostname))))
      throw Error('Set AGENTGUARD_URL to an HTTPS or loopback origin')
    if(!/^ag_live_[A-Za-z0-9_-]{43}$/.test(key))throw Error('Invalid AGENTGUARD_AGENT_KEY')
    this.#url=ep.origin+'/agent/events'
    this.#key=key
    this.runId=runId
  }
  async #send(data){
    const r=await fetch(this.#url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+this.#key},
      body:JSON.stringify(data)})
    if(!r.ok)throw new Blocked('AgentGuard HTTP '+r.status+' for run '+this.runId)
    return r.json()
  }
  heartbeat(){return this.#send({kind:'heartbeat'})}
  // Only the read can be retried. Reconcile an uncertain write before resuming.
  async writeVerified(operationId,write,readBack,{expected,retryReads=false,timeout=120}={}){
    if(typeof operationId!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(operationId)||
       typeof write!=='function'||typeof readBack!=='function'||typeof retryReads!=='boolean'||
       !Number.isInteger(timeout)||timeout<1||timeout>3600||!record(expected)||!Object.keys(expected).length)
      throw Error('Provide a stable operation ID, write, read and nonempty trusted string record')
    const target={...expected}
    await this.step('Write once',()=>write(),{stepId:operationId+'-write',timeout})
    return this.step('Verify saved record',()=>readBack(),{
      expected:target,stepId:operationId+'-read',retrySafe:retryReads,timeout})
  }
  async step(label,operation,{expected,validate,retrySafe=false,stepId=randomUUID(),timeout=120}={}){
    if(expected!==undefined&&(validate||!record(expected)))throw Error('Use a flat string record or a validator')
    const check=expected!==undefined?'exact':validate?'validator':'execution'
    if(expected!==undefined)expected={...expected}
    let feedback=null
    for(let attempt=1;attempt<=3;attempt++){
      const id={run:this.runId,step:stepId,attempt}
      const start=await this.#send({...id,kind:'start',label,retry_safe:retrySafe,check,timeout})
      if(start.action!=='execute')throw new Blocked('Step denied: '+start.reason)
      const finish={...id,kind:'finish'}
      let value
      try {
        value=await operation(feedback)
        if(check==='exact'){
          if(!record(value))finish.error='invalid_output'
          else {value={...value};Object.assign(finish,{expected,observed:value})}
        }else if(validate){
          try{finish.valid=(await validate(value))===true}
          catch{finish.error='validation'}
        }
      } catch(err){finish.error=err?.name==='TimeoutError'?'timeout':'exception'}
      const verdict=await this.#send(finish)
      if(verdict.action==='accept'&&!finish.error)return value
      if(!retrySafe||verdict.action!=='retry')throw new Blocked('Run '+this.runId+' stopped: '+verdict.reason)
      feedback={reason:verdict.reason,fields:verdict.fields,attempt}
      await wait(250*2**(attempt-1))
    }
    throw new Blocked('Retry ceiling reached')
  }
}

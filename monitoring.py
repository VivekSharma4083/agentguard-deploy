"""Encrypted monitor credentials, scoped relay calls and restart-safe periodic checks."""
import asyncio
import base64
import hashlib
import json
import logging
import os
import re
import secrets
import time
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

import direct

LOG = logging.getLogger("uvicorn.error")
# Dashboard agents and SDK agents are disjoint. The unique text credential column
# holds either a 64-character SDK digest, NULL, or this bounded encrypted envelope.
PREFIX = re.compile(r"^m1:(\d{13}):([a-f0-9]{24}):(\d{4}):([01]):")
LIMIT = 2400  # below PostgreSQL's default unique B-tree index tuple limit
SCHEDULES = (0, 5, 15, 60, 360, 1440)


def now():
    return int(time.time()*1000)


def cipher():
    raw = os.environ.get("AGENTGUARD_MONITOR_KEY")
    if not raw:
        return None
    try:
        key=base64.b64decode(raw,altchars=b"-_",validate=True)
        if len(key)!=32:
            raise ValueError
        return AESGCM(key)
    except ValueError:
        raise RuntimeError("AGENTGUARD_MONITOR_KEY must be a base64 encoded 32-byte key") from None


class Change(BaseModel):
    model_config=ConfigDict(extra="forbid",strict=True)
    action: Literal["save","remove","rotate","schedule"]
    spec: direct.TestSpec | None = None
    minutes: int = Field(default=0,ge=0,le=1440)


@dataclass(repr=False)
class Monitor:
    agent: str
    workspace: str | None
    spec: direct.TestSpec
    minutes: int
    due: int
    generation: str
    access: str
    since: int

    @property
    def provider(self):
        return self.agent.split("_")[1]

    def seal(self,box):
        prefix=f"m1:{self.due:013d}:{self.generation}:{self.minutes:04d}:{int(self.spec.repeatable)}:"
        data=self.spec.model_dump(exclude_defaults=True,exclude={"token"})
        data["token"]=self.spec.token.get_secret_value()
        raw=json.dumps([data,self.access,self.since],ensure_ascii=False,separators=(",",":")).encode()
        nonce=secrets.token_bytes(12)
        payload=box.encrypt(nonce,raw,binding(self.agent,self.workspace,prefix))
        value=prefix+base64.urlsafe_b64encode(nonce+payload).decode("ascii")
        if len(value)>LIMIT:
            raise HTTPException(422,"Saved connection is too large. Shorten the test message and retry instruction.")
        return value


def binding(agent,workspace,prefix):
    return json.dumps([agent,workspace,prefix],separators=(",",":")).encode()


def summary(value):
    match=PREFIX.match(value or "")
    if match:
        due,_,minutes,safe=match.groups()
        return dict(minutes=int(minutes),due=int(due),repeatable=safe=="1")
    return None


def open_monitor(box,agent,workspace,value):
    match=PREFIX.match(value or "")
    if not match:
        raise HTTPException(404,"No saved monitor")
    if not box:
        raise HTTPException(503,"Monitoring is unavailable")
    try:
        blob=base64.urlsafe_b64decode(value[match.end():])
        raw=box.decrypt(blob[:12],blob[12:],binding(agent,workspace,match.group()))
        data,access,since=json.loads(raw)
        return Monitor(agent,workspace,direct.TestSpec.model_validate(data),
                       int(match[3]),int(match[1]),match[2],access,since)
    except (ValueError,InvalidTag,TypeError,ValidationError):
        raise HTTPException(503,"Cannot unlock this connection. Check the deployment key.") from None


def fingerprint(token):
    return hashlib.sha256(token.encode()).hexdigest()


def relay_key(request):
    matched=re.fullmatch(r"Bearer (ag_run_[a-zA-Z0-9_-]{43})",request.headers.get("authorization",""))
    if not matched:
        raise HTTPException(401,"A relay key is required")
    return matched[1]


def modify(box,agent,workspace,value,change):
    if change.action=="remove":
        return None,{"monitor":None}
    if not box:
        raise HTTPException(503,"The server has no monitoring key")
    native=agent.startswith("ui_executions_")
    token=None
    if change.action=="save":
        spec=change.spec
        if not spec:
            raise HTTPException(422,"Enter the connection details")
        try:
            direct.validate_config(agent.split("_")[1],spec)
        except direct.Problem as exc:
            raise HTTPException(422,str(exc)) from None
        minutes=1 if native else change.minutes
        monitor=Monitor(agent,workspace,spec,minutes,now() if minutes else 0,
                        secrets.token_hex(12),"",now())
    else:
        monitor=open_monitor(box,agent,workspace,value)
        if native:
            raise HTTPException(409,"Use Pause or Disconnect for an execution watcher")
        if change.action=="schedule":
            monitor=replace(monitor,minutes=change.minutes,due=now() if change.minutes else 0)
    if not native:
        if monitor.minutes not in SCHEDULES:
            raise HTTPException(422,"Select a supported frequency")
        if monitor.minutes and not monitor.spec.repeatable:
            raise HTTPException(422,"Only repeatable operations can be scheduled")
        if change.action in ("save","rotate"):
            token="ag_run_"+secrets.token_urlsafe(32)
            monitor=replace(monitor,access=fingerprint(token),generation=secrets.token_hex(12))
    value=monitor.seal(box)
    response={"monitor":summary(value)}
    if token:
        response["key"]=token
    return value,response


def input_for(body,spec):
    if not isinstance(body,dict):
        raise HTTPException(422,"Send a JSON object with a text input")
    inputs=[body[k] for k in {spec.input_name,"input","chatInput","task","message","prompt"} if k in body]
    if len(inputs)!=1 or not isinstance(inputs[0],str) or not 1<=len(inputs[0].strip())<=6000:
        raise HTTPException(422,"Send one text input, up to 6000 characters")
    return spec.model_copy(update={"task":inputs[0].strip()})


def run_id(request):
    key=request.headers.get("idempotency-key")
    if key is None:
        return "relay-"+secrets.token_hex(12)
    if not re.fullmatch(r"[!-~]{1,128}",key):
        raise HTTPException(422,"Invalid idempotency key")
    return "relay-"+fingerprint(key)[:40]


async def watch(monitor,execute,history):
    """Observe completed, saved executions. Only the configured workflow can be retried."""
    spec=monitor.spec
    api=spec.endpoint.rstrip("/")
    if not api.endswith("/api/v1"):
        api+="/api/v1"
    path=api+"/executions"
    headers={"X-N8N-API-KEY":spec.token.get_secret_value()}
    try:
        listing=await asyncio.wait_for(direct.request(
            path+"?workflowId="+spec.model+"&limit=50&includeData=false",headers,None),35)
        rows=listing["data"]
        if not isinstance(rows,list):
            raise direct.Problem("Invalid executions listing")
    except Exception:
        async def offline(attempt):
            return "","Workflow status unavailable","exception"
        await execute(monitor,"sync-"+str(monitor.due),"Sync",spec,offline)
        return
    # Most items recur across polls. The transactional start check remains the
    # final authority for concurrently observed executions.
    known=await asyncio.to_thread(history,monitor)
    if known is None:
        return
    for item in reversed(rows[:50]):
        if (not isinstance(item,dict) or item.get("workflowId")!=spec.model or item.get("retryOf")
                or item.get("mode")=="retry" or item.get("status") not in ("error","success","crashed","canceled")):
            continue
        original=str(item.get("id",""))
        if not re.fullmatch(r"[0-9]{1,24}",original):
            continue
        try:
            stopped=datetime.fromisoformat(item["stoppedAt"].replace("Z","+00:00"))
            finished=int(stopped.timestamp()*1000)
        except (ValueError,KeyError,AttributeError,OverflowError):
            continue
        # Do not replay historical failures or catch up a backlog after an outage.
        if not max(monitor.since,now()-900000)<=finished<=now()+30000:
            continue
        run="n8n-"+fingerprint(api+":"+spec.model)[:12]+"-"+original
        if run in known:
            continue
        retryable=(spec.repeatable and item["status"]=="error" and not item.get("retrySuccessId"))
        async def result(attempt):
            if attempt==1:
                if item["status"]=="success":
                    return "success","",""
                return "","Execution failed","" if retryable else "exception"
            try:
                # Recheck the original just before asking n8n to rerun the failed execution.
                async with asyncio.timeout(43):
                    prior=await direct.request(path+"/"+original+"?includeData=false",headers,None)
                    if (prior.get("workflowId")!=spec.model or prior.get("status")!="error"
                            or prior.get("retrySuccessId") or prior.get("retryOf")):
                        raise direct.Problem("Execution no longer eligible")
                    key=fingerprint(spec.model+":"+original)
                    job=await direct.request(path+"/"+original+"/retry",{**headers,"Idempotency-Key":key},
                                             {"loadWorkflow":True},job=True)
                    child=str(job.get("id",""))
                    if not re.fullmatch(r"[0-9]{1,24}",child) or child==original:
                        raise direct.Problem("Missing retry execution")
                    for _ in range(15):
                        verified=await direct.request(path+"/"+child+"?includeData=false",headers,None)
                        if verified.get("workflowId")!=spec.model or str(verified.get("retryOf"))!=original:
                            raise direct.Problem("Retry identity mismatch")
                        if verified.get("status")=="success" and verified.get("finished") is True:
                            return "success","",""
                        if verified.get("status") not in ("new","running","waiting","queued"):
                            break
                        await asyncio.sleep(2)
            except TimeoutError:
                return "","Retry not confirmed","timeout"
            except Exception:
                return "","Retry not confirmed","exception"
            return "","Retry failed","exception"
        try:
            await execute(monitor,run,"Observed",spec.model_copy(update={"repeatable":retryable}),
                          result,step="workflow")
        except HTTPException as exc:
            if exc.status_code!=409:
                raise


def install(app,session,sql,lock,accounts,throttle,agent_type,execute):
    box=cipher()
    app.state.monitoring=bool(box)

    def read(agent,workspace,external=False):
        with session(read=True) as db:
            suffix,values=(" AND workspace=?",(workspace,)) if accounts and not external else ("",())
            fields="digest,state"+(",workspace" if accounts else "")
            row=sql(db,"SELECT "+fields+" FROM live_agents WHERE id=?"+suffix,agent,*values).fetchone()
        if not row or row[1]=="revoked" or not summary(row[0]):
            raise HTTPException(401 if external else 404,"Connection unavailable")
        return open_monitor(box,agent,row[2] if accounts else None,row[0]),row[1]

    @app.post("/live/agents/{agent}/monitor")
    def manage(request:Request,agent:agent_type,change:Change):
        workspace=request.state.workspace if accounts else None
        with session() as db:
            suffix,values=(" AND workspace=?",(workspace,)) if accounts else ("",())
            row=sql(db,"SELECT digest,state FROM live_agents WHERE id=?"+suffix+lock,agent,*values).fetchone()
            if not row:
                raise HTTPException(404,"Unknown agent")
            if row[1]=="revoked" or not agent.startswith("ui_"):
                raise HTTPException(409,"Use a dashboard connection")
            value,result=modify(box,agent,workspace,row[0],change)
            sql(db,"UPDATE live_agents SET digest=? WHERE id=?",value,agent)
            return result

    @app.post("/relay/{agent}",include_in_schema=False)
    async def relay(request:Request,agent:agent_type):
        key=relay_key(request)
        monitor,state=await asyncio.to_thread(read,agent,None,True)
        if not monitor.access or not secrets.compare_digest(monitor.access,fingerprint(key)):
            raise HTTPException(401,"Invalid relay key")
        if state!="enabled":
            raise HTTPException(409,"Agent paused")
        if int(request.headers.get("content-length",0))>32000:
            raise HTTPException(413,"Input too large")
        try:
            spec=input_for(await request.json(),monitor.spec)
        except (ValueError,RecursionError):
            raise HTTPException(422,"Send JSON with a text input") from None
        await asyncio.to_thread(throttle,"relay",agent,30)
        result=await execute(monitor,run_id(request),"External",spec)
        if result["phase"] not in ("passed","recovered"):
            raise HTTPException(409,{"message":"AgentGuard withheld the output","run":result["run"],
                                     "reason":result.get("reason","blocked")})
        return {k:result[k] for k in ("run","phase","attempt","output")}

    app.state.relay=relay

    @app.post("/live/agents/{agent}/check")
    async def check_saved(request:Request,agent:agent_type):
        workspace=request.state.workspace if accounts else None
        monitor,state=await asyncio.to_thread(read,agent,workspace)
        if state!="enabled" or monitor.provider=="executions":
            raise HTTPException(409,"Connection unavailable for a saved check")
        await asyncio.to_thread(throttle,"dashboard-tests",workspace or request.client.host,10)
        result=await execute(monitor,"saved-"+secrets.token_hex(12),"Saved",monitor.spec)
        return {k:result[k] for k in ("run","phase","attempt")}

    def claim():
        # Atomically advance the due time before leaving the transaction. Other
        # replicas skip locked rows. Never replay an ambiguous in-flight call.
        at=now()
        cols="id,digest"+(",workspace" if accounts else "")
        suffix=" FOR UPDATE SKIP LOCKED" if lock else ""
        with session() as db:
            rows=sql(db,"SELECT "+cols+" FROM live_agents WHERE state='enabled' "
                     "AND digest>=? AND digest<? ORDER BY digest LIMIT 8"+suffix,
                     "m1:0000000000001:",f"m1:{at+1:013d}:").fetchall()
            for row in rows:
                try:
                    monitor=open_monitor(box,row[0],row[2] if accounts else None,row[1])
                except HTTPException:
                    LOG.error("Monitor credential unavailable. Check the server key.")
                    continue
                if monitor.minutes:
                    updated=replace(monitor,due=at+monitor.minutes*60000)
                    sql(db,"UPDATE live_agents SET digest=? WHERE id=?",updated.seal(box),monitor.agent)
                    return monitor

    def history(monitor):
        with session() as db:
            row=sql(db,"SELECT digest,state FROM live_agents WHERE id=?"+lock,monitor.agent).fetchone()
            match=PREFIX.match(row[0] or "") if row else None
            if not match or match[2]!=monitor.generation or row[1]!="enabled":
                return None
            sql(db,"UPDATE live_agents SET seen=? WHERE id=?",now(),monitor.agent)
            return {r[0] for r in sql(db,"SELECT run_key FROM live_events WHERE agent=? "
                                       "ORDER BY id DESC LIMIT 300",monitor.agent)}

    async def tick():
        monitor=await asyncio.to_thread(claim)
        if not monitor:
            return False
        if monitor.provider=="executions":
            await watch(monitor,execute,history)
        else:
            await execute(monitor,f"probe-{monitor.generation}-{monitor.due}","Scheduled",monitor.spec)
        return True

    async def worker():
        while True:
            try:
                found=await tick()
            except Exception:
                # Provider exceptions may include secrets. Log only the category.
                LOG.warning("Monitor cycle failed. The next scheduled check will retry.")
                found=False
            await asyncio.sleep(0.4 if found else 10)

    app.state.tick=tick
    app.state.monitor_worker=worker

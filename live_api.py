"""Operator management and scoped agent callbacks for one AgentGuard workspace."""
import hashlib
import json
import os
import re
import secrets
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from workflow import check_records, tracer
from reliability import replay_attempts

ROOT = Path(__file__).resolve().parent
SCHEMA = (ROOT / "live_schema.sql").read_text(encoding="utf-8-sig")
Key = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,80}$")]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1,
                                        max_length=72, pattern=r"^[\p{L}\p{N} _./:-]+$")]
Text = Annotated[str, StringConstraints(max_length=2048)]
Column = Annotated[str, StringConstraints(min_length=1, max_length=80)]
Record = Annotated[dict[Column, Text], Field(max_length=64)]
Retries = Annotated[int, Field(ge=0, le=2)]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Register(Payload):
    name: Label
    retries: Retries = 1


class Command(Payload):
    action: Literal["pause","resume","rotate","revoke","policy"]
    retries: Retries | None = None


class Heartbeat(Payload):
    kind: Literal["heartbeat"]


class Step(Payload):
    run: Key
    step: Key
    attempt: int = Field(ge=1,le=3)


class Start(Step):
    kind: Literal["start"]
    label: Label
    retry_safe: bool = False
    check: Literal["exact","validator","execution"]
    timeout: int = Field(default=120,ge=1,le=3600)


class Finish(Step):
    kind: Literal["finish"]
    error: Literal["exception","timeout","validation","invalid_output"] | None = None
    expected: Record | None = None
    observed: Record | None = None
    valid: bool | None = None


Event = Annotated[Heartbeat | Start | Finish, Field(discriminator="kind")]
AGENTS = "id,name,state,retries,created,seen,passed,failed,recovered,blocked"
EVENTS = "id,agent,run_key,step_key,label,attempt,phase,safe,check_type,event_time,deadline,elapsed,reason,fields"
REVIEW = "run_key,step_key,label,attempt,phase,safe,check_type,event_time,reason"


def event_dict(row):
    item=dict(zip(EVENTS.split(","),row))
    item["fields"]=json.loads(item["fields"])
    item["safe"]=bool(item["safe"])
    return item


def now_ms():
    return int(time.time()*1000)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def credential(request):
    header = request.headers.get("authorization","")
    if not re.fullmatch(r"Bearer ag_live_[A-Za-z0-9_-]{43}",header):
        raise HTTPException(401,"Agent key required")
    return digest(header[7:])


def decision(event, mode):
    """Return the failure class and field names, never raw values."""
    if event.error:
        return event.error, []
    if mode == "exact":
        if event.expected is None or event.observed is None:
            raise HTTPException(422,"Exact checks require expected and observed records")
        result = check_records(event.expected,event.observed)
        names = result["missing"] + result["changed"] + result["unexpected"]
        return ("mismatch" if names else ""), names
    if event.expected is not None or event.observed is not None:
        raise HTTPException(422,"Records require exact mode")
    if mode == "validator" and event.valid is None:
        raise HTTPException(422,"Missing validator verdict")
    return ("validation" if event.valid is False else ""), []


def install(app, connection, postgres, throttle, accounts=False):
    lock = " FOR UPDATE" if postgres else ""
    def sql(db, query, *args):
        return db.execute(query.replace("?","%s") if postgres else query,args)

    @contextmanager
    def session(read=False):
        with connection(read=read) as db:
            if not postgres:
                if not db.execute("SELECT 1 FROM sqlite_master WHERE name='live_waits'").fetchone():
                    db.executescript(SCHEMA.replace("BIGSERIAL","INTEGER"))
                if not read:
                    db.execute("BEGIN IMMEDIATE")
            elif os.getenv("GUARD_ENV")!="production":
                db.execute(SCHEMA)
            yield db

    @app.get("/live/sdk/{filename}",include_in_schema=False)
    def sdk(filename: Literal["agentguard_live.py","agentguard_live.mjs","live_example.py"]):
        return FileResponse(ROOT/filename,filename=filename,media_type="application/octet-stream")

    @app.post("/live/agents",status_code=201)
    def register(request:Request, config:Register):
        key = "ag_live_"+secrets.token_urlsafe(32)
        ident = secrets.token_hex(10)
        with session() as db:
            params=(ident,config.name,digest(key),"enabled",config.retries,now_ms())
            if accounts:
                wid=request.state.workspace
                sql(db,"SELECT id FROM workspaces WHERE id=? FOR UPDATE",wid)
                if sql(db,"SELECT count(*) FROM live_agents WHERE workspace=? AND state!='revoked'",wid).fetchone()[0]>=50:
                    raise HTTPException(409,"Revoke an unused key before adding more agents.")
                sql(db,"INSERT INTO live_agents(id,name,digest,state,retries,created,workspace) VALUES(?,?,?,?,?,?,?)",
                    *params,wid)
            else:
                sql(db,"INSERT INTO live_agents(id,name,digest,state,retries,created) VALUES(?,?,?,?,?,?)",*params)
        return {"id":ident,"key":key}

    @app.post("/live/agents/{agent}")
    def manage(request:Request, agent:Key, command:Command):
        with session() as db:
            scope,params=(" AND workspace=?",(request.state.workspace,)) if accounts else ("",())
            agent_row=sql(db,"SELECT state FROM live_agents WHERE id=?"+scope+lock,agent,*params).fetchone()
            if not agent_row:
                raise HTTPException(404,"Unknown agent")
            if agent_row[0]=="revoked":
                raise HTTPException(409,"Key permanently revoked")
            if command.action=="policy":
                if command.retries is None:
                    raise HTTPException(422,"Choose a retry limit")
                sql(db,"UPDATE live_agents SET retries=? WHERE id=?",command.retries,agent)
            elif command.action=="rotate":
                key="ag_live_"+secrets.token_urlsafe(32)
                sql(db,"UPDATE live_agents SET digest=?,seen=NULL WHERE id=?",digest(key),agent)
                return {"id":agent,"key":key}
            elif command.action=="revoke":
                sql(db,"UPDATE live_agents SET state='revoked',digest=NULL WHERE id=?",agent)
                sql(db,"DELETE FROM live_waits WHERE agent=?",agent)
            else:
                state="enabled" if command.action=="resume" else "paused"
                sql(db,"UPDATE live_agents SET state=? WHERE id=?",state,agent)
        return {"id":agent}

    def owned(db,request,agent):
        suffix,params=(" AND workspace=?",(request.state.workspace,)) if accounts else ("",())
        if not sql(db,"SELECT 1 FROM live_agents WHERE id=?"+suffix,agent,*params).fetchone():
            raise HTTPException(404,"Unknown agent")

    @app.get("/live/agents/{agent}/analysis")
    def analysis(request:Request,agent:Key):
        with session(read=True) as db:
            owned(db,request,agent)
            rows=sql(db,"SELECT "+REVIEW+" FROM live_events WHERE agent=? ORDER BY id DESC LIMIT 600",
                     agent).fetchall()
        return replay_attempts([dict(zip(REVIEW.split(","),row)) for row in rows])

    @app.get("/live/agents/{agent}/runs/{run}")
    def review(request:Request,agent:Key,run:Key,after:int=Query(0,ge=0,le=2**63-1)):
        with session(read=True) as db:
            owned(db,request,agent)
            base=" FROM live_events WHERE agent=? AND run_key=?"
            # Freeze each page at a committed high-water mark so that a new
            # failure cannot become visible before the corresponding attempt.
            head=sql(db,"SELECT id"+base+" ORDER BY id DESC LIMIT 1",agent,run).fetchone()
            if not head:
                raise HTTPException(404,"Unknown run")
            base="SELECT "+EVENTS+base+" AND id<=?"
            first=sql(db,base+" AND reason<>'' ORDER BY id LIMIT 1",agent,run,head[0]).fetchone()
            rows=sql(db,base+" AND id>? ORDER BY id LIMIT 51",agent,run,head[0],after).fetchall()
        return dict(run=run,first_failure=event_dict(first) if first else None,
                    events=list(map(event_dict,rows[:50])),more=len(rows)>50,newest=head[0])

    @app.get("/live")
    def snapshot(request:Request, agent:Key|None=None,run:Key|None=None,limit:int=Query(80,ge=1,le=200),
                 after:int|None=Query(None,ge=0,le=2**63-1),
                 before:int|None=Query(None,ge=1,le=2**63-1),roster:bool=False,
                 revision:str|None=Query(None,pattern=r"^[0-9a-f]{64}$")):
        if (after is not None or before is not None) and (not agent or roster
                or (before is not None and after is not None)):
            raise HTTPException(422,"Use one cursor for one agent")
        filters,values=[],[]
        scope,params="",()
        if accounts:
            scope,params=" WHERE workspace=?",(request.state.workspace,)
            filters.append("agent IN (SELECT id FROM live_agents WHERE workspace=?)")
            values.append(request.state.workspace)
        for col,val in (("agent",agent),("run_key",run)):
            if val:
                filters.append(col+"=?")
                values.append(val)
        where=" WHERE "+" AND ".join(filters) if filters else ""
        with session(read=True) as db:
            agents=sql(db,"SELECT "+AGENTS+" FROM live_agents"+scope+" ORDER BY created DESC",*params).fetchall()
            # Inserts are serialized per agent, so a cursor never skips a
            # concurrent insert that committed out of order for another agent.
            suffix,cursor="",()
            if after is not None:
                suffix,cursor=" AND id>?",(after,)
            elif before is not None:
                suffix,cursor=" AND id<?",(before,)
            rows=[] if roster else sql(db,"SELECT "+EVENTS+" FROM live_events"+where+suffix+
                " ORDER BY id DESC LIMIT ?",*values,*cursor,limit+1).fetchall()
            # A vanished worker cannot send a failure callback. Identify any
            # step that has no matching completion, even outside the feed.
            condition=where+(" AND " if filters else " WHERE ")+"deadline < ?"
            stalled=[] if roster else sql(db,"SELECT agent,run_key,label,deadline FROM live_waits"+condition+
                        " ORDER BY deadline DESC LIMIT 40",*values,now_ms()).fetchall()
        events=list(map(event_dict,rows[:limit]))
        version=digest(json.dumps(agents,separators=(",",":")))
        return dict(now=now_ms(),revision=version,
                    agents=None if version==revision else [dict(zip(AGENTS.split(","),a)) for a in agents],
                    events=events,more=len(rows)>limit,
                    stalled=[dict(zip(("agent","run_key","label","deadline"),r)) for r in stalled])

    @app.post("/agent/events")
    def ingest(request:Request,event:Event):
        token=credential(request)
        with tracer.start_as_current_span("live.step") as span, session() as db:
            row=sql(db,"SELECT id,state,retries FROM live_agents WHERE digest=?"+lock,token).fetchone()
            if not row or row[1]=="revoked":
                raise HTTPException(401,"Invalid or revoked agent key")
            agent,state,retries=row
            throttle("agent",agent,600)
            now=now_ms()
            sql(db,"UPDATE live_agents SET seen=? WHERE id=?",now,agent)
            if isinstance(event,Heartbeat):
                return {"agent":agent,"state":state}
            span.set_attribute("agent.id",agent)
            span.set_attribute("step.attempt",event.attempt)
            previous=sql(db,"SELECT "+EVENTS+" FROM live_events WHERE agent=? AND run_key=? ORDER BY id DESC LIMIT 1",
                         agent,event.run).fetchone()
            prev=dict(zip(EVENTS.split(","),previous)) if previous else {}
            old=prev.get("phase")
            same=prev.get("step_key")==event.step
            fields=[]
            elapsed=None
            reason=""
            if isinstance(event,Start):
                if state!="enabled":
                    return {"action":"block","reason":"paused"}
                if old=="blocked" or (old in ("started","retry") and now>prev["deadline"]):
                    return {"action":"block","reason":"closed_run"}
                if old=="started":
                    raise HTTPException(409,"A step is in progress. Use a separate run for parallel work.")
                if old=="retry":
                    if (not same or event.attempt!=prev["attempt"]+1 or event.label!=prev["label"]
                            or event.check!=prev["check_type"] or not event.retry_safe):
                        raise HTTPException(409,"Retry the failed step in sequence")
                    if event.attempt>retries+1:
                        return {"action":"block","reason":"policy_changed"}
                elif event.attempt!=1 or sql(db,"SELECT 1 FROM live_events WHERE agent=? AND run_key=? AND step_key=? LIMIT 1",
                                             agent,event.run,event.step).fetchone():
                    raise HTTPException(409,"Use a fresh step ID and start at attempt one")
                label,safe,mode=event.label,int(event.retry_safe),event.check
                deadline=now+event.timeout*1000
                phase,action="started","execute"
            else:
                if not same or old!="started" or event.attempt!=prev["attempt"]:
                    raise HTTPException(409,"No matching open attempt")
                label,safe,mode=prev["label"],prev["safe"],prev["check_type"]
                elapsed=max(0,now-prev["event_time"])
                deadline=prev["deadline"]
                reason,fields=decision(event,mode)
                if now>deadline:
                    reason="deadline"
                if state!="enabled":
                    reason="paused"
                if reason:
                    if safe and event.attempt<=retries and reason not in ("paused","deadline"):
                        phase,action="retry","retry"
                        deadline=now+60000
                    else:
                        phase,action="blocked","block"
                else:
                    phase,action=("recovered" if event.attempt>1 else "passed"),"accept"
                sql(db,"""UPDATE live_agents SET passed=passed+?,failed=failed+?,
                    recovered=recovered+?,blocked=blocked+? WHERE id=?""",
                    int(action=="accept"),int(bool(reason)),int(phase=="recovered"),int(phase=="blocked"),agent)
            if phase in ("started","retry"):
                sql(db,"""INSERT INTO live_waits(agent,run_key,label,deadline) VALUES(?,?,?,?)
                        ON CONFLICT(agent,run_key) DO UPDATE SET label=excluded.label,deadline=excluded.deadline""",
                    agent,event.run,label,deadline)
            else:
                sql(db,"DELETE FROM live_waits WHERE agent=? AND run_key=?",agent,event.run)
            sql(db,"""INSERT INTO live_events(agent,run_key,step_key,label,attempt,phase,safe,check_type,
                    event_time,deadline,elapsed,reason,fields) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                agent,event.run,event.step,label,event.attempt,phase,safe,mode,now,deadline,elapsed,reason,json.dumps(fields))
            span.set_attribute("step.phase",phase)
            return {"action":action,"reason":reason,"fields":fields,"phase":phase}

    app.state.ingest=ingest

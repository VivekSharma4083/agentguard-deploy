"""Durable, append-only imports. Each checkpoint and its output commit together."""
import json
import os
from typing import Annotated
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from workflow import tracer

Key = Annotated[str, StringConstraints(pattern=r'^[A-Za-z0-9_-]{8,80}$')]
Text = Annotated[str, StringConstraints(max_length=512)]
Row = Annotated[dict[Text, Text], Field(min_length=1, max_length=40)]


class Import(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: list[Row] = Field(min_length=1, max_length=1000)
    proposed: list[Row] = Field(max_length=1000)

    @model_validator(mode="after")
    def validate_rows(self):
        for rows in (self.source, self.proposed):
            ids = [r.get("id") for r in rows]
            if not all(ids) or len(set(ids)) != len(ids):
                raise ValueError("Every row needs a unique nonempty id")
        if {r["id"] for r in self.proposed} - {r["id"] for r in self.source}:
            raise ValueError("Agent introduced unknown IDs")
        return self


def routes(connection, postgres, accounts=False):
    router = APIRouter(prefix="/imports")
    def sql(db, query, *params):
        return db.execute(query.replace("?", "%s") if postgres else query, params)

    def init(db):
        if postgres and os.getenv("GUARD_ENV") == "production":
            return
        db.execute("""CREATE TABLE IF NOT EXISTS imports (
            job TEXT PRIMARY KEY, payload TEXT NOT NULL, cursor_pos INTEGER NOT NULL,
            repairs INTEGER NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""")
        db.execute("""CREATE TABLE IF NOT EXISTS staged_records (
            job TEXT NOT NULL, pos INTEGER NOT NULL, value_json TEXT NOT NULL,
            PRIMARY KEY (job, pos), FOREIGN KEY(job) REFERENCES imports(job))""")

    def fetch(db, job, lock=False):
        suffix = " FOR UPDATE" if lock and postgres else ""
        row = sql(db, "SELECT payload,cursor_pos,repairs FROM imports WHERE job=?"+suffix,job).fetchone()
        if not row:
            raise HTTPException(404, "Unknown import")
        return json.loads(row[0]), row[1], row[2]

    def summary(job, data, pos, repairs):
        total = len(data["source"])
        return dict(job=job.split(":")[-1], processed=pos, total=total, corrected=repairs,
                    status="complete" if pos == total else "pending")

    @router.put("/{job}")
    def submit(request: Request, job: Key, data: Import):
        if accounts:
            job=request.state.workspace+":"+job
        payload = json.dumps(data.model_dump(),sort_keys=True)
        with connection() as db:
            init(db)
            sql(db, """INSERT INTO imports(job,payload,cursor_pos,repairs)
                VALUES(?,?,0,0) ON CONFLICT(job) DO NOTHING""",job,payload)
            existing, pos, repairs = fetch(db, job)
            if existing != data.model_dump():
                raise HTTPException(409,"Job key already bound to different input")
            return summary(job,existing,pos,repairs)

    @router.post("/{job}/advance")
    def advance(request: Request, job: Key):
        if accounts:
            job=request.state.workspace+":"+job
        with tracer.start_as_current_span("import.checkpoint") as span, connection() as db:
            if not postgres:
                db.execute("BEGIN IMMEDIATE")
            init(db)
            data, pos, repairs = fetch(db,job,True)
            proposed = {r["id"]:r for r in data["proposed"]}
            batch = data["source"][pos:pos+100]
            pending = []
            for i, expected in enumerate(batch,pos):
                candidate = proposed.get(expected["id"])
                if candidate != expected:
                    repairs += 1
                    candidate = expected
                pending.append((job,i,json.dumps(candidate)))
            if pending:
                args = "%s,%s,%s" if postgres else "?,?,?"
                db.cursor().executemany(f"INSERT INTO staged_records VALUES({args})",pending)
            output = sql(db,"""SELECT value_json FROM staged_records WHERE job=? AND pos>=?
                            ORDER BY pos""",job,pos).fetchall()
            if [json.loads(r[0]) for r in output] != batch:
                raise HTTPException(409,"Destination mismatch. Checkpoint reverted.")
            pos += len(batch)
            sql(db,"UPDATE imports SET cursor_pos=?,repairs=? WHERE job=?",pos,repairs,job)
            span.set_attribute("records.processed",pos)
            return summary(job,data,pos,repairs)

    @router.get("/{job}")
    def result(request: Request, job: Key):
        if accounts:
            job=request.state.workspace+":"+job
        with connection(read=True) as db:
            init(db)
            data,pos,repairs = fetch(db,job)
            status = summary(job,data,pos,repairs)
            if status["status"] == "complete":
                values = sql(db,"SELECT value_json FROM staged_records WHERE job=? ORDER BY pos",job)
                records = [json.loads(r[0]) for r in values]
                if records != data["source"]:
                    raise HTTPException(409,"Stored records failed audit")
                status["records"] = records
            return status
    return router

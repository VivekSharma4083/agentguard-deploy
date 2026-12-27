import asyncio
import json
import monitoring
import jwt
from imports_api import routes
import live_api
import accounts
from starlette.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
import os
import hashlib
import secrets
import sqlite3
import time
from threading import BoundedSemaphore
from contextlib import closing, contextmanager, asynccontextmanager, nullcontext
from pathlib import Path
from typing import Literal

import psycopg
from psycopg_pool import ConnectionPool, PoolTimeout
from prometheus_client import Counter, Histogram, generate_latest, CONTENT_TYPE_LATEST
import redis
from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.responses import FileResponse, Response
from fastapi.exceptions import RequestValidationError
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from pydantic import BaseModel, Field, ConfigDict
from engine import migrate, benchmark
from workflow import replay, run, check_records, tracer

ROOT = Path(__file__).resolve().parent
DB = ROOT / "history.sqlite"
DSN = os.getenv("DATABASE_URL")
PASSWORD = os.getenv("GUARD_PASSWORD")
CACHE = redis.from_url(os.environ["REDIS_URL"], socket_timeout=2, socket_connect_timeout=2) if os.getenv("REDIS_URL") else None
ISSUER = os.getenv("OIDC_ISSUER")
AUDIENCE = os.getenv("OIDC_AUDIENCE")
JWKS = os.getenv("OIDC_JWKS_URL")
PUBLIC = os.getenv("GUARD_PUBLIC") == "1"
DOMAIN = os.getenv("GUARD_HOSTS", "127.0.0.1,localhost,testserver")
ORIGIN = os.getenv("ACCOUNT_ORIGIN")
RAILWAY = bool(ORIGIN and os.getenv("RAILWAY_SERVICE_ID") and ORIGIN.startswith("https://"))
if ORIGIN:
    if PUBLIC or PASSWORD or ISSUER or os.getenv("GUARD_ENV") != "production":
        raise RuntimeError("Use account mode on a dedicated production database without operator access")
    DOMAIN = accounts.validate(ORIGIN)
if PUBLIC and (not ISSUER or not DOMAIN or any(x in DOMAIN for x in ("*",",","/"))
               or os.getenv("GUARD_ENV") != "production"):
    raise RuntimeError("Public access requires one exact host, OIDC and production mode")
if os.getenv("GUARD_ENV") == "production" and not (
        DSN and CACHE and (ORIGIN or ISSUER or (PASSWORD and len(PASSWORD) >= 16))):
    raise RuntimeError("Production requires Postgres, Redis and operator authentication")
if ISSUER and (not ISSUER.startswith("https://") or not AUDIENCE or not JWKS or not JWKS.startswith("https://")):
    raise RuntimeError("Configure OIDC audience and HTTPS signing key endpoint")
keys = jwt.PyJWKClient(JWKS, timeout=4) if ISSUER else None
POOLS = {}
BENCHMARK = BoundedSemaphore(1)
MODEL = BoundedSemaphore(1)
REQUESTS = Counter("guard_http_requests","HTTP response count",["route","status"])
LATENCY = Histogram("guard_http_duration_seconds","Server time to response headers",["route"])
DB_WAIT = Histogram("guard_db_wait_seconds","Database connection checkout",["operation"])
DB_TIME = Histogram("guard_db_transaction_seconds","Database work including commit",["operation"])


@asynccontextmanager
async def lifespan(application):
    backup_stop = None
    workers=[]
    try:
        if DSN:
            # Keep dashboard reads available when durable commits queue on disk.
            for operation in ("read","write"):
                read = operation=="read" and os.getenv("GUARD_ENV")=="production"
                options = "-c statement_timeout=15000 -c lock_timeout=4000"
                if read:
                    options += " -c default_transaction_read_only=on"
                POOLS[operation] = ConnectionPool(
                    DSN, name=operation, min_size=2, max_size=8, max_waiting=24,
                    timeout=4, reconnect_timeout=10, open=True,
                    kwargs={"connect_timeout":4,"options":options,"autocommit":read},
                    check=ConnectionPool.check_connection)
            if os.getenv("GUARD_ENV") == "production":
                with connection(read=True) as db:
                    enabled=db.execute("SELECT to_regclass('public.guard_users') IS NOT NULL").fetchone()[0]
                    if enabled != bool(ORIGIN):
                        raise RuntimeError("Account mode and operator mode require separate databases")
        if ORIGIN and os.getenv("ARCHIVE_RECIPIENT"):
            import cloud_backup
            backup_stop = cloud_backup.start(DSN, CACHE)
        if application.state.monitoring:
            workers=[asyncio.create_task(application.state.monitor_worker()) for _ in range(2)]
        yield
    finally:
        for task in workers:
            task.cancel()
        if workers:
            await asyncio.gather(*workers,return_exceptions=True)
        if backup_stop:
            backup_stop.set()
        for pool in POOLS.values():
            pool.close()
        POOLS.clear()
        if CACHE:
            CACHE.close()


def throttle(bucket, identity, limit):
    if CACHE is None:
        return
    key = "guard:"+bucket+":"+hashlib.sha256(identity.encode()).hexdigest()
    count, ttl = CACHE.eval("""
        local n=redis.call('incr',KEYS[1])
        if n==1 then redis.call('expire',KEYS[1],60) end
        return {n,redis.call('ttl',KEYS[1])}
    """, 1, key)
    if count > limit:
        raise HTTPException(429,"Rate limit exceeded",headers={"Retry-After":str(max(1,ttl))})


@contextmanager
def slot(gate, timeout=0):
    if not gate.acquire(timeout=timeout):
        raise HTTPException(429,"Worker busy",headers={"Retry-After":"5"})
    try:
        yield
    finally:
        gate.release()


def authorize(request: Request, auth: HTTPBasicCredentials | None = Depends(HTTPBasic(auto_error=False))):
    if request.url.path == "/readyz":
        return
    identity = request.client.host
    write = request.method in ("POST","PUT")
    if write and request.headers.get("sec-fetch-site") in ("cross-site","same-site"):
        raise HTTPException(403)
    if ORIGIN:
        if ORIGIN.startswith("https:"):
            identity = request.headers.get("x-real-ip" if RAILWAY else "x-guard-client",identity)
        throttle("edge",identity,3600)
    if PUBLIC:
        throttle("edge", request.headers.get("x-guard-client", identity), 3600)
    # The ingestion handler authenticates its own scoped credential in the
    # same transaction that checks revocation and records the event.
    if request.scope.get("endpoint") is app.state.ingest:
        live_api.credential(request)
        return
    if request.scope.get("endpoint") is app.state.relay:
        monitoring.relay_key(request)
        return
    if request.headers.get("authorization","").lower().startswith(("bearer ag_live_","bearer ag_run_")):
        raise HTTPException(403,"Agent credentials cannot manage a workspace")
    if ORIGIN:
        identity = account_auth(request,identity,write)
        if not identity:
            return
    elif keys:
        header = request.headers.get("authorization", "")
        token = header[7:] if header.startswith("Bearer ") else ""
        if PUBLIC and not header:
            token = request.headers.get("x-forwarded-access-token","")
            if write and request.headers.get("origin") != "https://"+DOMAIN:
                raise HTTPException(403,"Invalid browser origin")
        if not token or len(token)>8192:
            raise HTTPException(401, headers={"WWW-Authenticate":"Bearer"})
        try:
            signing = keys.get_signing_key_from_jwt(token)
            claims = jwt.decode(token,signing.key,algorithms=["RS256"],issuer=ISSUER,
                                audience=AUDIENCE,options={"require":["exp","iat","sub"]})
        except jwt.PyJWKClientConnectionError:
            raise HTTPException(503,"Identity service unavailable")
        except (jwt.PyJWTError, ValueError, TypeError):
            raise HTTPException(401,"Invalid access token")
        scopes = str(claims.get("scope","")).split()
        monitor = request.url.path=="/ops/metrics" and "agentguard:metrics" in scopes
        if not monitor and "agentguard:operator" not in scopes:
            raise HTTPException(403,"Operator scope required")
        identity = claims["sub"]
    elif PASSWORD and (not auth or auth.username != "operator" or
                     not secrets.compare_digest(auth.password.encode(), PASSWORD.encode())):
        raise HTTPException(401, headers={"WWW-Authenticate": "Basic"})
    if write:
        throttle("write",identity,30)
        if (PUBLIC or ORIGIN) and request.url.path == "/benchmark":
            throttle("benchmark",identity,2)
    elif PUBLIC or ORIGIN:
        throttle("read",identity,600)


app = FastAPI(title="AgentGuard", dependencies=[Depends(authorize)], lifespan=lifespan,
              docs_url=None if PASSWORD or ISSUER or ORIGIN else "/docs", redoc_url=None,
              openapi_url=None if PASSWORD or ISSUER or ORIGIN else "/openapi.json")


app.add_middleware(TrustedHostMiddleware, allowed_hosts=DOMAIN.split(",")+(
    ["healthcheck.railway.app"] if RAILWAY else []))


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    return JSONResponse({"detail":"Invalid request body or parameters"},422)


@app.exception_handler(redis.RedisError)
@app.exception_handler(psycopg.OperationalError)
@app.exception_handler(PoolTimeout)
async def unavailable(request, exc):
    return JSONResponse({"detail":"Storage temporarily unavailable"},503,headers={"Retry-After":"5"})


@app.middleware("http")
async def limits(request, call_next):
    start = time.perf_counter()
    if RAILWAY and request.url.path != "/readyz" and request.headers.get("host") != DOMAIN:
        return JSONResponse({"detail":"Invalid host"},400)
    if request.method in ("POST","PUT"):
        size = request.headers.get("content-length","")
        if not size.isdecimal() or len(size)>9 or "transfer-encoding" in request.headers:
            return JSONResponse({"detail":"Explicit length required"},411)
        if int(size)>2_000_000:
            return JSONResponse({"detail":"Request too large"},413)
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
    finally:
        route = getattr(request.scope.get("route"),"path","unmatched")
        REQUESTS.labels(route,str(status)).inc()
        LATENCY.labels(route).observe(time.perf_counter()-start)
    response.headers.update({"X-Content-Type-Options":"nosniff","Cache-Control":"no-store",
        "Content-Security-Policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"})
    if request.url.path == "/docs" and not PASSWORD and not keys:
        del response.headers["Content-Security-Policy"]
    return response


class Run(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scenario: Literal["clean", "swap", "omit", "persistent"] = "swap"
    guarded: bool = True
    fault_batch: int = Field(6, ge=1, le=10)
    @classmethod
    def allowed_models(cls):
        return os.getenv("GUARD_MODELS","qwen2.5:0.5b").split(",")

    model: str | None = Field(None, pattern=r"^[a-zA-Z0-9._:/-]{1,90}$")


def check_model(config):
    if config.model and ORIGIN:
        raise HTTPException(422,"Local model review is disabled in account mode")
    if config.model and (PASSWORD or ISSUER) and config.model not in config.allowed_models():
        raise HTTPException(422,"Model is not enabled")


class Records(BaseModel):
    expected: dict[str, str] = Field(max_length=256)
    observed: dict[str, str] = Field(max_length=256)


@contextmanager
def connection(read=False):
    if DSN:
        operation="read" if read else "write"
        pool=POOLS.get(operation)
        started=time.monotonic()
        acquired=None
        try:
            with (pool.connection() if pool else psycopg.connect(DSN,connect_timeout=4)) as db:
                acquired=time.monotonic()
                DB_WAIT.labels(operation).observe(acquired-started)
                if os.getenv("GUARD_ENV") != "production":
                    db.execute("CREATE TABLE IF NOT EXISTS runs(id BIGSERIAL PRIMARY KEY, data TEXT NOT NULL)")
                yield db
        finally:
            if acquired is not None:
                DB_TIME.labels(operation).observe(time.monotonic()-acquired)
    else:
        with closing(sqlite3.connect(DB)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, data TEXT)")
            yield db


if ORIGIN:
    account_auth=accounts.install(app,ORIGIN,connection,throttle,slot)

app.include_router(routes(connection, bool(DSN), bool(ORIGIN)))
live_api.install(app, connection, bool(DSN), throttle, bool(ORIGIN))


@app.get("/")
def dashboard():
    if ORIGIN:
        html=(ROOT/"index.html").read_text(encoding="utf-8-sig")
        return Response(html.replace("Customer migration","Agent reliability").replace('<html lang="en">','<html lang="en" data-accounts>'),media_type="text/html")
    return FileResponse(ROOT / "index.html", headers={"Cache-Control":"no-store"})


@app.get("/dashboard.js")
def bundle():
    return FileResponse(ROOT / "dashboard.js", media_type="application/javascript")


@app.get("/icon.svg", include_in_schema=False)
def icon():
    return Response(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">'
        '<rect width="40" height="40" rx="9" fill="#060607"/>'
        '<path d="M20 5Q27 9 33 10V17Q33 28 20 35Q7 28 7 17V10Q13 9 20 5Z'
        'M13 19L18 24L27 14" fill="none" stroke="white" stroke-width="2.5"/></svg>',
        media_type="image/svg+xml")


@app.get("/health")
def health():
    with connection(read=True) as db:
        db.execute("SELECT id FROM runs LIMIT 1")
    if CACHE:
        CACHE.ping()
    return dict(storage="PostgreSQL" if DSN else "SQLite", redis=bool(CACHE), docs=not (PASSWORD or ISSUER or ORIGIN))


@app.get("/readyz",include_in_schema=False)
def ready():
    health()
    return {"ready":True}


@app.get("/ops/metrics",include_in_schema=False)
def metrics():
    return Response(content=generate_latest(),media_type=CONTENT_TYPE_LATEST)


@app.get("/preview")
def preview():
    return dict(id=None, **migrate())


@app.post("/verify")
def verify(records: Records):
    return check_records(records.expected, records.observed)


@app.post("/replay")
def paired(config: Run):
    check_model(config)
    with (slot(MODEL) if config.model else nullcontext()), tracer.start_as_current_span("paired-replay"):
        return replay.invoke({"config":config.model_dump()})


@app.post("/runs")
def execute(request: Request, config: Run):
    check_model(config)
    with (slot(MODEL) if config.model else nullcontext()):
        result = run(config.model_dump())
    with connection() as db:
        if ORIGIN:
            key=db.execute("INSERT INTO runs(data,workspace) VALUES (%s,%s) RETURNING id",
                           (json.dumps(result),request.state.workspace)).fetchone()[0]
        else:
            placeholder = "%s" if DSN else "?"
            key = db.execute(f"INSERT INTO runs(data) VALUES ({placeholder}) RETURNING id",
                             (json.dumps(result),)).fetchone()[0]
    return dict(id=key, **result)


@app.get("/runs")
def history(request: Request):
    with connection(read=True) as db:
        where,params=(" WHERE workspace=%s",(request.state.workspace,)) if ORIGIN else ("",())
        rows=db.execute("SELECT id,data FROM runs"+where+" ORDER BY id DESC LIMIT 20",params).fetchall()
    return JSONResponse([dict(id=key, **json.loads(data)) for key,data in rows])


@app.get("/runs/{key}")
def detail(request: Request, key: int):
    with connection(read=True) as db:
        where,params=(" AND workspace=%s",(key,request.state.workspace)) if ORIGIN else ("",(key,))
        row = db.execute("SELECT data FROM runs WHERE id=" + ("%s" if DSN else "?")+where,params).fetchone()
    if not row:
        raise HTTPException(404, "Unknown run")
    return dict(id=key, **json.loads(row[0]))


class Suite(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    scenarios: list[Literal["clean", "swap", "omit", "persistent"]] = Field(
        default_factory=lambda: ["clean", "swap", "omit", "persistent"], min_length=1, max_length=4)
    batches: list[int] = Field(default_factory=lambda: list(range(1, 11)), min_length=1, max_length=10)


@app.post("/benchmark")
def compare(suite: Suite | None = None):
    selection = suite or Suite()
    if (any(n < 1 or n > 10 for n in selection.batches)
            or len(set(selection.batches)) != len(selection.batches)
            or len(set(selection.scenarios)) != len(selection.scenarios)):
        raise HTTPException(422, "Choose unique scenarios and batch positions from 1 to 10.")
    with slot(BENCHMARK), tracer.start_as_current_span("benchmark"):
        return benchmark(selection.scenarios, selection.batches)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)

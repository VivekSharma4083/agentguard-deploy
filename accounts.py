"""Self-service account mode. Each session selects one owned workspace."""
import hashlib
import re
import secrets
from threading import BoundedSemaphore
from urllib.parse import urlsplit

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,32}$")
    password: str = Field(min_length=15, max_length=256)


class Reset(Login):
    code: str = Field(max_length=100)


class Space(BaseModel):
    name: str = Field(pattern=r"^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,31}$")


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def derive(password, salt):
    return hashlib.pbkdf2_hmac("sha256",password.encode(),bytes.fromhex(salt),600000).hex()


def validate(origin):
    parsed = urlsplit(origin)
    if not (re.fullmatch(r"https://[a-z0-9][a-z0-9.-]*[a-z0-9]",origin)
            or re.fullmatch(r"http://127\.0\.0\.1:[0-9]{2,5}",origin)):
        raise RuntimeError("ACCOUNT_ORIGIN must be one HTTPS origin or an explicit loopback port")
    return parsed.hostname


def install(app, origin, connection, throttle, slot):
    secure = origin.startswith("https://")
    cookie = "__Host-ag_session" if secure else "ag_local_session"
    # Cap CPU use and the number of FastAPI threads waiting for a hash slot.
    admission = BoundedSemaphore(6)
    hashing = BoundedSemaphore(2)

    def hash_password(password, salt):
        with slot(admission), slot(hashing, timeout=2):
            return derive(password, salt)

    def sid(request):
        return digest(request.cookies.get(cookie,""))

    def issue(request, response, db, workspace):
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM guard_sessions WHERE expires<=now() OR digest=%s",(sid(request),))
        db.execute("INSERT INTO guard_sessions(digest,workspace) VALUES(%s,%s)",(digest(token),workspace))
        response.set_cookie(cookie,token,max_age=43200,secure=secure,httponly=True,samesite="strict")
        return {"workspace":workspace}

    def authenticate(request, identity, write):
        path = request.url.path
        if path in ("/","/icon.svg","/dashboard.js"):
            return
        if path == "/ops/metrics":
            raise HTTPException(404)
        if write and request.headers.get("origin") != origin:
            raise HTTPException(403,"Invalid browser origin")
        if path in ("/auth/login","/auth/signup","/auth/reset"):
            throttle("signin",identity,18)
            if path == "/auth/signup":
                throttle("signup",identity,5)
            return
        if cookie in request.cookies:
            with connection(read=True) as db:
                row = db.execute("""SELECT w.owner,w.id FROM guard_sessions s
                    JOIN workspaces w ON w.id=s.workspace
                    WHERE s.digest=%s AND s.expires>now()""",(sid(request),)).fetchone()
            if row:
                request.state.username,request.state.workspace = row
                if path != "/auth/session" and (write or "x-workspace" in request.headers):
                    if request.headers.get("x-workspace") != row[1]:
                        raise HTTPException(412,"Active workspace changed. Reload this page.")
                return row[0]
        if path != "/auth/session":
            raise HTTPException(401,"Sign in to continue")

    @app.get("/auth/session")
    def session(request: Request):
        if not hasattr(request.state,"username"):
            return {"username":None}
        user=request.state.username
        with connection(read=True) as db:
            spaces=db.execute("SELECT id,name FROM workspaces WHERE owner=%s ORDER BY created",(user,))
            return dict(username=user,workspace=request.state.workspace,
                        spaces=[dict(id=i,name=n) for i,n in spaces])

    @app.post("/auth/signup",status_code=201)
    def signup(request: Request, response: Response, form: Login):
        user=form.username.lower()
        salt=secrets.token_hex(16)
        workspace=secrets.token_hex(16)
        verifier=hash_password(form.password,salt)
        with connection() as db:
            if not db.execute("""INSERT INTO guard_users(username,salt,verifier)
                VALUES(%s,%s,%s) ON CONFLICT DO NOTHING RETURNING username""",
                (user,salt,verifier)).fetchone():
                raise HTTPException(409,"Choose another username.")
            db.execute("INSERT INTO workspaces(id,owner,name) VALUES(%s,%s,'Personal')",(workspace,user))
            return issue(request,response,db,workspace)

    @app.post("/auth/login")
    def login(request: Request, response: Response, form: Login):
        user=form.username.lower()
        throttle("username",user,10)
        with connection(read=True) as db:
            row=db.execute("SELECT salt,verifier FROM guard_users WHERE username=%s",(user,)).fetchone()
        candidate=hash_password(form.password,row[0] if row else "00"*16)
        if not row or not secrets.compare_digest(candidate,row[1]):
            raise HTTPException(401,"Incorrect username or password.")
        with connection() as db:
            if not db.execute("SELECT 1 FROM guard_users WHERE username=%s AND verifier=%s FOR UPDATE",
                              (user,candidate)).fetchone():
                raise HTTPException(401,"Please sign in again.")
            workspace=db.execute("SELECT id FROM workspaces WHERE owner=%s ORDER BY created LIMIT 1",
                                 (user,)).fetchone()[0]
            return issue(request,response,db,workspace)

    @app.post("/auth/recovery")
    def recovery(request: Request):
        code=secrets.token_urlsafe(32)
        with connection() as db:
            db.execute("UPDATE guard_users SET recovery=%s WHERE username=%s",
                       (digest(code),request.state.username))
        return {"code":code}

    @app.post("/auth/reset")
    def reset(request: Request, response: Response, form: Reset):
        user=form.username.lower()
        salt=secrets.token_hex(16)
        verifier=hash_password(form.password,salt)
        with connection() as db:
            if not db.execute("""UPDATE guard_users SET salt=%s,verifier=%s,recovery=NULL
                    WHERE username=%s AND recovery=%s RETURNING username""",
                    (salt,verifier,user,digest(form.code))).fetchone():
                raise HTTPException(401,"Invalid username or recovery code.")
            db.execute("""DELETE FROM guard_sessions WHERE workspace IN
                          (SELECT id FROM workspaces WHERE owner=%s)""",(user,))
            workspace=db.execute("SELECT id FROM workspaces WHERE owner=%s ORDER BY created LIMIT 1",
                                 (user,)).fetchone()[0]
            return issue(request,response,db,workspace)

    @app.post("/auth/logout")
    def logout(request: Request, response: Response):
        with connection() as db:
            db.execute("DELETE FROM guard_sessions WHERE digest=%s",(sid(request),))
        response.delete_cookie(cookie,secure=secure,httponly=True,samesite="strict")
        return {"ok":True}

    @app.post("/auth/workspaces")
    def create(request: Request, response: Response, form: Space):
        user=request.state.username
        workspace=secrets.token_hex(16)
        with connection() as db:
            db.execute("SELECT 1 FROM guard_users WHERE username=%s FOR UPDATE",(user,))
            if db.execute("SELECT count(*) FROM workspaces WHERE owner=%s",(user,)).fetchone()[0]>=20:
                raise HTTPException(409,"Workspace limit reached.")
            if not db.execute("""INSERT INTO workspaces(id,owner,name) VALUES(%s,%s,%s)
                    ON CONFLICT DO NOTHING RETURNING id""",(workspace,user,form.name.strip())).fetchone():
                raise HTTPException(409,"That workspace already exists.")
            return issue(request,response,db,workspace)

    @app.post("/auth/switch/{workspace}")
    def switch(request: Request, response: Response, workspace: str):
        with connection() as db:
            if not db.execute("SELECT 1 FROM workspaces WHERE id=%s AND owner=%s",
                              (workspace,request.state.username)).fetchone():
                raise HTTPException(404,"Unknown workspace.")
            return issue(request,response,db,workspace)

    return authenticate

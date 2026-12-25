"""AgentGuard client. Python 3.10+, standard library only. One instance per sequential run."""
import asyncio
import http.client
import inspect
import json
import os
import re
import secrets
import threading
import time
from urllib.parse import urlsplit


class Blocked(RuntimeError):
    """The caller must stop this run. Never consume unapproved output."""


class AgentGuard:
    def __init__(self, url=None, key=None, run_id=None):
        self.endpoint = urlsplit(url or os.environ["AGENTGUARD_URL"])
        ep = self.endpoint
        if (ep.username is not None or not ep.hostname or ep.path not in ("", "/") or ep.query or ep.fragment
                or not (ep.scheme == "https" or (ep.scheme=="http" and ep.hostname in ("localhost","127.0.0.1","::1")))):
            raise ValueError("Set AGENTGUARD_URL to the HTTPS origin or a loopback origin")
        self._key = key or os.environ["AGENTGUARD_AGENT_KEY"]
        if not re.fullmatch(r"ag_live_[A-Za-z0-9_-]{43}",self._key):
            raise ValueError("Invalid AGENTGUARD_AGENT_KEY")
        self.run_id = run_id or secrets.token_hex(12)
        self._stop = threading.Event()
        self._thread = None

    def _send(self, data):
        ep=self.endpoint
        cls=http.client.HTTPSConnection if ep.scheme=="https" else http.client.HTTPConnection
        conn=cls(ep.hostname,ep.port,timeout=10)
        try:
            conn.request("POST","/agent/events",json.dumps(data).encode(),
                         {"Content-Type":"application/json","Authorization":"Bearer "+self._key})
            response=conn.getresponse()
            if response.status!=200:
                raise Blocked("AgentGuard HTTP "+str(response.status)+" for run "+self.run_id)
            return json.loads(response.read())
        except (OSError,http.client.HTTPException,ValueError) as exc:
            raise Blocked("AgentGuard unreachable. Check run "+self.run_id+" before resuming.") from exc
        finally:
            conn.close()

    def heartbeat(self):
        return self._send({"kind":"heartbeat"})

    def __enter__(self):
        if self.heartbeat()["state"]!="enabled":
            raise Blocked("Agent paused by operator")
        self._stop.clear()
        def pulse():
            while not self._stop.wait(15):
                try:
                    self.heartbeat()
                except Blocked:
                    # Each step also needs explicit approval before it can run.
                    continue
        self._thread=threading.Thread(target=pulse,daemon=True)
        self._thread.start()
        return self

    def __exit__(self,*exc):
        self._stop.set()
        self._thread.join(timeout=1)

    def write_verified(self, operation_id, write, read_back, *, expected,
                       retry_reads=False, timeout=120):
        """Run one write, then verify a separate, side-effect-free read.

        Reuse the same run and operation ID to reject duplicate submissions.
        A failure can mean the write already happened. Reconcile before resuming.
        """
        if not isinstance(operation_id,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", operation_id):
            raise ValueError("Provide a stable operation ID of 1 to 64 letters, digits, _ or -")
        if inspect.iscoroutinefunction(write) or inspect.iscoroutinefunction(read_back):
            raise ValueError("Provide synchronous callbacks to write_verified")
        if (not callable(write) or not callable(read_back) or not _record(expected)
                or not expected or type(retry_reads) is not bool
                or type(timeout) is not int or not 1 <= timeout <= 3600):
            raise ValueError("Provide a write, a read and a nonempty trusted string record")
        target = dict(expected)
        self.step("Write once", lambda _: write(), step_id=operation_id+"-write", timeout=timeout)
        return self.step("Verify saved record", lambda _: read_back(), expected=target,
                         step_id=operation_id+"-read", retry_safe=retry_reads, timeout=timeout)

    def step(self, label, operation, *, expected=None, validate=None, retry_safe=False,
             step_id=None, timeout=120):
        """operation(feedback) returns a proposal. Only an approved proposal is returned.

        expected is a trusted flat string record. For private or arbitrary output
        types, validate(output) must return True. Without either, only exceptions
        and deadlines are checked. Set actual timeouts on provider calls as well.
        """
        if expected is not None and validate is not None:
            raise ValueError("Choose expected or validate")
        if expected is not None:
            expected=dict(expected)
            if not _record(expected):
                raise ValueError("Expected must be a flat string record. Use validate for other types.")
        mode="exact" if expected is not None else "validator" if validate is not None else "execution"
        step_id=step_id or secrets.token_hex(10)
        feedback=None
        for attempt in range(1,4):
            identity=dict(run=self.run_id,step=step_id,attempt=attempt)
            start=self._send(dict(identity,kind="start",label=label,retry_safe=retry_safe,
                                  check=mode,timeout=timeout))
            if start.get("action")!="execute":
                raise Blocked("Step denied: "+start.get("reason","unknown"))
            finish=dict(identity,kind="finish")
            failure=None
            try:
                output=operation(feedback)
            except Exception as exc:
                finish["error"]="timeout" if isinstance(exc,TimeoutError) else "exception"
                failure=exc
            else:
                if mode=="exact":
                    if _record(output):
                        output=dict(output)
                        finish.update(expected=expected,observed=output)
                    else:
                        finish["error"]="invalid_output"
                elif validate is not None:
                    try:
                        finish["valid"]=validate(output) is True
                    except Exception as exc:
                        failure=exc
                        finish["error"]="validation"
            result=self._send(finish)
            if result.get("action")=="accept" and failure is None and "error" not in finish:
                return output
            if not retry_safe or result.get("action")!="retry":
                raise Blocked("Run "+self.run_id+" stopped: "+result.get("reason","unknown")) from failure
            feedback={"reason":result["reason"],"fields":result["fields"],"attempt":attempt}
            time.sleep(.25*2**(attempt-1))
        raise Blocked("Retry ceiling reached")

    async def astep(self,label,operation,**kwargs):
        """Async operation(feedback) with the same validation contract as step()."""
        loop=asyncio.get_running_loop()
        stopped=threading.Event()
        def call(feedback):
            if stopped.is_set():
                raise asyncio.CancelledError()
            return asyncio.run_coroutine_threadsafe(operation(feedback),loop).result()
        try:
            return await asyncio.to_thread(self.step,label,call,**kwargs)
        finally:
            stopped.set()


def _record(value):
    return (isinstance(value,dict) and len(value)<=64 and
            all(isinstance(k,str) and 0<len(k)<=80 and isinstance(v,str) and len(v)<=2048
                for k,v in value.items()))


if __name__=="__main__":
    print(AgentGuard().heartbeat())

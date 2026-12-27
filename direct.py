"""One-shot dashboard connectors. No provider credentials or bodies in stored events."""
import asyncio
import ipaddress
import json
import math
import os
import re
import socket
from collections import Counter
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, SecretStr, model_validator

Provider = Literal["router", "openai", "langgraph", "crewai", "n8n", "chat", "webhook", "local","executions"]
NAMES = {"router":"Ticket router", "openai":"OpenAI", "langgraph":"LangGraph",
         "crewai":"CrewAI", "n8n":"n8n", "chat":"Chat API", "webhook":"Webhook", "local":"Workspace model",
         "executions":"n8n workflow"}
FIELD = r"^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$"
LOCAL = os.getenv("AGENTGUARD_MODEL_ORIGIN", "").rstrip("/")
LOCAL_MODEL = os.getenv("AGENTGUARD_MODEL_NAME", "qwen2.5:0.5b")
MAX_RESPONSE = 256 * 1024


class Problem(Exception):
    """User-facing diagnostic. Never include the remote error, URL or request."""


class TestSpec(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    task: str = Field(min_length=1, max_length=6000)
    rule: Literal["present","equals","contains","json","field"]
    target: str = Field(default="",max_length=512)
    path: str = Field(default="",max_length=120,pattern=r"^[\w.-]*$")
    correction: str = Field(default="",max_length=1200)
    repeatable: bool = False
    endpoint: str = Field(default="",max_length=1600,repr=False)
    token: SecretStr = Field(default=SecretStr(""),max_length=2048)
    model: str = Field(default="",max_length=128,pattern=r"^[\w./:-]*$")
    input_name: str = Field(default="input",pattern=FIELD)
    output_name: str = Field(default="",max_length=120,pattern=r"^[\w.-]*$")
    auth: Literal["bearer","api-key","none"] = "bearer"

    @model_validator(mode="after")
    def check(self):
        if self.rule in ("equals","contains","field") and not self.target:
            raise ValueError("Add an expected value")
        if self.rule=="field" and not self.path:
            raise ValueError("Add a JSON field")
        if not re.fullmatch(r"[\x21-\x7e]*", self.token.get_secret_value()):
            raise ValueError("Invalid credential")
        return self


def validate_config(provider, spec):
    if provider=="local" and not LOCAL:
        raise Problem("This server has no workspace model.")
    if provider in ("openai","langgraph","chat") and not spec.model:
        raise Problem("Enter a model, prompt or assistant ID.")
    if provider in ("openai","crewai","executions") and not spec.token.get_secret_value():
        raise Problem("Enter the provider credential.")
    if provider=="executions" and not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}",spec.model):
        raise Problem("Enter the n8n workflow ID")
    if provider not in ("openai","router","local"):
        address=parse_url(spec.endpoint)
        if provider in ("crewai","langgraph","executions") and address.query:
            raise Problem("Paste the deployment base URL without query parameters.")


def parse_url(url):
    try:
        if not url.isascii() or "\\" in url or any(c.isspace() or ord(c)<32 for c in url):
            raise ValueError
        parsed=urlsplit(url)
        if (parsed.scheme!="https" or parsed.username is not None or parsed.fragment
                or parsed.port not in (None,443) or not parsed.hostname
                or not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?",parsed.hostname)
                or "." not in parsed.hostname or parsed.hostname.endswith((".internal",".local",".localhost"))):
            raise ValueError
        return parsed
    except (ValueError,UnicodeError):
        raise Problem("Use a public HTTPS URL on port 443 without a username or fragment.") from None


def global_address(address):
    ip=ipaddress.ip_address(address)
    # IPv4-only egress also excludes IPv6 translation and tunnel addresses.
    return (ip.version==4 and ip.is_global and not ip.is_multicast and not ip.is_reserved
            and not ip.is_loopback and not ip.is_link_local and not ip.is_unspecified
            and ip != ipaddress.ip_address("168.63.129.16"))


async def request(url,headers,body,*,local=False,job=False):
    """Resolve once and send only to a validated IPv4 address, preserving TLS SNI."""
    extensions={}
    if not local:
        parsed=parse_url(url)
        host=parsed.hostname
        answers=await asyncio.get_running_loop().getaddrinfo(
            host,443,family=socket.AF_INET,type=socket.SOCK_STREAM)
        addresses=[row[4][0] for row in answers]
        if not addresses or not all(global_address(ip) for ip in addresses):
            raise Problem("Use an agent hosted on a public HTTPS address.")
        url=parsed._replace(netloc=addresses[0]).geturl()
        headers={**headers,"Host":host}
        extensions={"sni_hostname":host}
    headers={**headers,"Accept":"application/json","Accept-Encoding":"identity"}
    async with httpx.AsyncClient(timeout=httpx.Timeout(30,connect=7),trust_env=False,
                                 follow_redirects=False) as client:
        async with client.stream("GET" if body is None else "POST",url,headers=headers,
                                 json=body,extensions=extensions) as r:
            if r.status_code in (401,403):
                raise Problem("The provider denied access. Check the credential and permissions.")
            if 300<=r.status_code<400:
                raise Problem("Redirect refused. Paste the final HTTPS address.")
            if r.status_code==202 and not job:
                raise Problem("Only a receipt was returned. Configure the endpoint to return a finished answer.")
            if not 200<=r.status_code<300:
                raise Problem(f"Provider returned HTTP {r.status_code}. Check the deployment and inputs.")
            if r.headers.get("content-encoding","identity").lower()!="identity":
                raise Problem("The agent must accept uncompressed responses.")
            raw=bytearray()
            async for chunk in r.aiter_raw():
                raw.extend(chunk)
                if len(raw)>MAX_RESPONSE:
                    raise Problem("The response exceeded 256 KB. Request a shorter answer.")
            if not raw:
                return None
            mime=r.headers.get("content-type","").split(";")[0].strip().lower()
            if mime=="text/plain":
                return raw.decode("utf-8")
            if mime!="application/json" and not mime.endswith("+json"):
                raise Problem("Expected JSON or plain text. Check the agent URL.")
            return json.loads(raw)


# A small supervised text classifier. The first pass uses the subject. The
# recovery pass reads the full ticket. The expected route never enters inference.
TRAINING={
    "Billing": "invoice payment refund charge charged billed billing duplicate card receipt price money subscription fee payment",
    "Access": "account access sign login password locked reset authentication sign in login credentials unlock account",
    "Delivery": "order parcel shipment address delivered shipping delivery package late tracking courier delivery missing order"
}
_COUNTS={label:Counter(text.split()) for label,text in TRAINING.items()}
_VOCAB=set().union(*_COUNTS.values())


def route_ticket(task,attempt):
    subject=task.partition("\n")[0]
    text=subject if attempt==1 else task
    words=[w for w in re.findall("[a-z]+",text.lower()) if w in _VOCAB]
    if not words:
        return "Unclassified"
    def score(label):
        counts=_COUNTS[label]
        total=sum(counts.values())+len(_VOCAB)
        return sum(math.log((counts[w]+1)/total) for w in words)
    return max(_COUNTS,key=score)


def pick(value,path):
    for name in path.split("."):
        if isinstance(value,dict):
            value=value.get(name)
        elif isinstance(value,list) and name.isascii() and name.isdigit() and int(name)<len(value):
            value=value[int(name)]
        else:
            return None
    return value


def text_of(value):
    if value is None or value==[] or value=={}:
        return ""
    if isinstance(value,str):
        return value.strip()
    return json.dumps(value,ensure_ascii=False,allow_nan=False,separators=(",",":"))


def extract(value,path):
    if isinstance(value,list) and len(value)==1 and not path:
        value=value[0]
    if isinstance(value,dict) and (value.get("error") or value.get("__interrupt__")):
        raise Problem("The agent returned an error or asked for human input.")
    if path:
        value=pick(value,path)
    elif isinstance(value,dict):
        for field in ("output","answer","result","response","text","content"):
            if field in value:
                value=value[field]
                break
        else:
            if isinstance(value.get("messages"),list):
                messages=value["messages"]
                last=messages[-1] if messages else None
                value=last.get("content") if isinstance(last,dict) and (
                    last.get("type")=="ai" or last.get("role")=="assistant") else None
    return text_of(value)


def reject_constant(_):
    raise ValueError("Non-JSON number")


def check(output,spec):
    if not output.strip():
        return "No answer found. Check the output field."
    if spec.rule=="equals" and output.strip()!=spec.target:
        return "The answer did not match the expected text."
    if spec.rule=="contains" and spec.target.casefold() not in output.casefold():
        return "The required phrase was missing."
    if spec.rule in ("json","field"):
        try:
            value=json.loads(output,parse_constant=reject_constant)
        except (ValueError,RecursionError):
            return "The answer was not valid JSON."
        if not isinstance(value,dict) or not value:
            return "Expected a nonempty JSON object."
        if spec.rule=="field" and text_of(pick(value,spec.path))!=spec.target:
            return "The JSON field was missing or had a different value."
    return ""


async def invoke(provider,spec,attempt,feedback):
    if provider=="router":
        return route_ticket(spec.task,attempt)
    task=spec.task
    if attempt>1:
        task+="\n\nYour previous answer failed a check. "+feedback
        task+="\n"+(spec.correction or "Reconsider the task and return a corrected answer only.")
    token=spec.token.get_secret_value()
    bearer={"Authorization":"Bearer "+token} if token else {}
    base=spec.endpoint.rstrip("/")
    if provider=="openai":
        config=({"prompt":{"id":spec.model}} if spec.model.startswith("pmpt_") else {"model":spec.model})
        data=await request("https://api.openai.com/v1/responses",bearer,
                           {**config,"input":task,"store":False,"max_output_tokens":1024})
        if data.get("status")!="completed":
            raise Problem("OpenAI did not complete this response.")
        return "\n".join(part["text"] for item in data.get("output",[]) if item.get("type")=="message"
                         for part in item["content"] if part.get("type")=="output_text").strip()
    if provider in ("chat","local"):
        local=provider=="local"
        url=LOCAL+"/v1/chat/completions" if local else spec.endpoint
        data=await request(url,{} if local else bearer,
                           {"model":LOCAL_MODEL if local else spec.model,
                            "messages":[{"role":"user","content":task}],"stream":False,"max_tokens":512},
                           local=local)
        choice=data["choices"][0]
        if choice.get("finish_reason")!="stop":
            raise Problem("The agent did not return a finished answer.")
        return text_of(choice["message"]["content"])
    if provider=="langgraph":
        content=([{"role":"user","content":task}] if spec.input_name=="messages" else task)
        data=await request(base+"/runs/wait",{"X-Api-Key":token} if token else {},
                           {"assistant_id":spec.model,"input":{spec.input_name:content}})
    elif provider=="crewai":
        job=await request(base+"/kickoff",bearer,{"inputs":{spec.input_name:task}},job=True)
        ident=job.get("kickoff_id")
        if not isinstance(ident,str) or not re.fullmatch(r"[\w-]{1,128}",ident,re.ASCII):
            raise Problem("CrewAI did not return a kickoff ID.")
        for _ in range(15):
            await asyncio.sleep(2)
            data=await request(base+"/status/"+ident,bearer,None)
            state=str(data.get("state",data.get("status",""))).upper()
            if state in ("SUCCESS","COMPLETED","FINISHED"):
                break
            if state not in ("PENDING","STARTED","RUNNING","IN_PROGRESS","QUEUED"):
                raise Problem("CrewAI did not finish successfully. Inspect the deployment.")
        else:
            raise TimeoutError
    else:
        headers=({"X-Api-Key":token} if spec.auth=="api-key" and token else
                 bearer if spec.auth=="bearer" else {})
        data=await request(spec.endpoint,headers,{spec.input_name:task})
        if isinstance(data,dict) and (data.get("message")=="Workflow was started" or
                str(data.get("status","")).lower() in ("queued","accepted","pending","running")):
            raise Problem("The webhook returned a receipt. Set it to respond with the final agent answer.")
    return extract(data,spec.output_name)


async def predict(provider,spec,attempt,feedback):
    try:
        output=await asyncio.wait_for(invoke(provider,spec,attempt,feedback),timeout=45)
        # Fail closed if a misconfigured endpoint echoes a credential.
        if spec.token.get_secret_value() and spec.token.get_secret_value() in output:
            raise Problem("The endpoint echoed its credential. Check its configuration.")
        output.encode("utf-8")
        return output,check(output,spec),""
    except Problem as exc:
        return "",str(exc),"exception"
    except (TimeoutError,httpx.TimeoutException):
        return "","Provider timed out. Check the remote run before trying again.","timeout"
    except (OSError,httpx.HTTPError):
        return "","Could not reach the provider. Check DNS, TLS and the deployment URL.","exception"
    except (ValueError,AttributeError,TypeError,KeyError,IndexError,RecursionError):
        return "","Unexpected response. Check your provider and output field.","invalid_output"

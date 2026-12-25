"""A real LangGraph + Ollama example with optional first-attempt fault injection."""
import json
import os
from typing import TypedDict
from urllib.request import Request, urlopen
from langgraph.graph import StateGraph, START, END
from agentguard_live import AgentGuard


class Incident(TypedDict, total=False):
    description: str
    priority: str


def classify(description):
    body = {
        "model":os.getenv("OLLAMA_MODEL","qwen2.5:0.5b"),
        "prompt":"Classify the incident priority. Use urgent for a production outage. "
                 "Return JSON with priority only.\nIncident: "+description,
        "stream":False,
        "format":{"type":"object","properties":{"priority":{"type":"string","enum":["urgent","normal"]}},
                  "required":["priority"]},
        "options":{"temperature":0,"num_ctx":1024,"num_predict":40},
    }
    endpoint=os.getenv("OLLAMA_URL","http://127.0.0.1:11434").rstrip("/")
    request=Request(endpoint+"/api/generate", json.dumps(body).encode(), {"Content-Type":"application/json"})
    with urlopen(request,timeout=75) as response:
        payload=json.load(response)
    return json.loads(payload["response"])["priority"]


def execute(guard, inject=False):
    def route(incident):
        def propose(feedback):
            priority=classify(incident["description"])
            # The intentional error is in the adapter, not the model.
            field="severity" if inject and feedback is None else "priority"
            return {field:priority}
        # The expected label comes from an independently labeled test incident.
        return guard.step("Classify incident",propose,expected={"priority":"urgent"},
                          retry_safe=True,timeout=90,step_id="classify")

    def dispatch(incident):
        guard.step("Check routing policy",lambda _:incident["priority"],
                   validate=lambda label:label=="urgent",step_id="verify")
        return {"priority":incident["priority"]}

    graph=StateGraph(Incident)
    graph.add_node("route",route)
    graph.add_node("dispatch",dispatch)
    graph.add_edge(START,"route")
    graph.add_edge("route","dispatch")
    graph.add_edge("dispatch",END)
    return graph.compile().invoke({"description":"Production is offline. All customers are locked out."})


if __name__=="__main__":
    with AgentGuard() as guard:
        print("Run",guard.run_id,flush=True)
        result=execute(guard,os.getenv("INJECT_MAPPING_FAULT")=="1")
        print("Verified priority",result["priority"])

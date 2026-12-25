"""Replay the same controlled intervention under two execution policies."""
import os
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from opentelemetry import trace
from engine import migrate

if os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT"):
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    provider = TracerProvider()
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(provider)
tracer = trace.get_tracer("agentguard")


class State(TypedDict, total=False):
    config: dict
    baseline: dict
    guarded: dict
    delta: dict


def run(config):
    with tracer.start_as_current_span("migration") as span:
        result = migrate(**config)
        for key in ("scenario", "guarded", "status", "matches", "retries"):
            span.set_attribute(key, result[key])
        for event in result["events"]:
            span.add_event(event["kind"], {"batch": event["batch"]})
        return result


def compare(state):
    a, b = state["baseline"], state["guarded"]
    fault = next((e["batch"] for e in b["events"] if e["kind"] == "fault"), None)
    return {"delta": dict(avoided=a["corrupt"]-b["corrupt"],
                          additional_missing=b["missing"]-a["missing"],
                          latency_ms=round(b["ms"]-a["ms"], 3),
                          first_fault=fault, matches=b["matches"]-a["matches"])}


graph = StateGraph(State)
graph.add_node("control", lambda s: {"baseline": run(dict(s["config"], guarded=False, model=None))})
graph.add_node("protect", lambda s: {"guarded": run(dict(s["config"], guarded=True))})
graph.add_node("measure", compare)
graph.add_edge(START, "control")
graph.add_edge("control", "protect")
graph.add_edge("protect", "measure")
graph.add_edge("measure", END)
replay = graph.compile()


def check_records(expected: dict[str, str], observed: dict[str, str]) -> dict[str, object]:
    """Compare flat records without echoing their values."""
    changed = sorted(k for k in expected.keys() & observed.keys() if expected[k] != observed[k])
    return dict(verified=expected == observed, changed=changed,
                missing=sorted(expected.keys()-observed.keys()),
                unexpected=sorted(observed.keys()-expected.keys()))


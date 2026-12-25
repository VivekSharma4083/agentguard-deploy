"""Synthetic migration with a separately verified destination."""
import json
import os
import sqlite3
import time
from contextlib import closing
from urllib.request import Request, urlopen

PLANS = ("direct", "swap", "omit", "stop")


def local_model(model, evidence):
    prompt = (
        "Are the expected and observed records different? "
        "A missing observed record or a change in column order is a mismatch. "
        "Return mismatch true when different, false when identical. "
        "Compare: " + json.dumps({k:evidence[k] for k in ("expected","observed")}))
    schema = {"type":"object","additionalProperties":False,
              "properties":{"mismatch":{"type":"boolean"}},"required":["mismatch"]}
    payload = dict(model=model, prompt=prompt, stream=False, format=schema,
                   options={"temperature":0,"num_ctx":1024,"num_predict":64})
    request = Request(os.getenv("OLLAMA_URL","http://127.0.0.1:11434")+"/api/generate", json.dumps(payload).encode(),
                      {"Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        result = json.load(response)
    verdict = json.loads(result["response"])
    # The reviewer can veto a repair. Only deterministic policy chooses the write.
    plan = "direct" if verdict == {"mismatch": True} else "stop"
    return plan, result["prompt_eval_count"] + result["eval_count"]


def write_batch(db, rows, plan):
    if plan == "swap":
        rows = [(key, city, email) for key, email, city in rows]
    elif plan == "omit":
        rows = rows[:-1]
    db.executemany("INSERT INTO target VALUES (?,?,?)", rows)
    return "success"


def inspect_batch(db, rows):
    actual = db.execute("SELECT * FROM target WHERE id BETWEEN ? AND ? ORDER BY id",
                        (rows[0][0], rows[-1][0])).fetchall()
    if actual == rows:
        return None
    found = {row[0]: row for row in actual}
    expected = next(row for row in rows if found.get(row[0]) != row)
    observed = found.get(expected[0])
    reason = "Missing row" if observed is None else "Field mismatch"
    if observed and observed[1:] == expected[1:][::-1]:
        reason = "Email and city swapped"
    return dict(reason=reason, expected=expected, observed=observed)


def migrate(scenario="swap", guarded=True, fault_batch=6, model=None):
    start = time.perf_counter()
    events = []
    tokens = 0
    retries = detected = 0
    stopped = False

    def log(kind, message, **details):
        events.append(dict(batch=batch, kind=kind, message=message, **details))

    with closing(sqlite3.connect(":memory:")) as db:
        db.execute("ATTACH DATABASE ':memory:' AS source")
        db.execute("CREATE TABLE source.customers(id INTEGER PRIMARY KEY,email TEXT,city TEXT)")
        db.execute("CREATE TABLE target(id INTEGER PRIMARY KEY,email TEXT,city TEXT)")
        cities = ["Bengaluru", "Mysuru", "Chennai", "Pune"]
        db.executemany("INSERT INTO source.customers VALUES (?,?,?)",
                       ((i, f"user{i}@example.org", cities[i % 4]) for i in range(1, 1001)))
        db.commit()
        for batch in range(1, 11):
            rows = db.execute("SELECT * FROM source.customers ORDER BY id LIMIT 100 OFFSET ?",
                              ((batch - 1) * 100,)).fetchall()
            plan = "direct"
            if batch == fault_batch and scenario in ("swap", "omit"):
                plan = scenario
            for attempt in range(2):
                db.execute("SAVEPOINT checkpoint")
                if scenario == "persistent" and batch == fault_batch:
                    plan = "swap"
                reported = write_batch(db, rows, plan)
                log("write", f"Tool reported {reported} · IDs {rows[0][0]}–{rows[-1][0]}")
                error = inspect_batch(db, rows) if guarded else None
                if not error:
                    db.execute("RELEASE checkpoint")
                    log("verified" if guarded else "accepted",
                        "100 rows verified" if guarded else "Accepted without verification")
                    break
                detected += 1
                log("fault", error["reason"], evidence=error)
                db.execute("ROLLBACK TO checkpoint")
                db.execute("RELEASE checkpoint")
                log("rollback", "Batch reverted to last checkpoint")
                if attempt:
                    stopped = True
                    break
                plan = "direct"
                if model:
                    try:
                        plan, tokens = local_model(model, error)
                    except (OSError, ValueError, KeyError, TypeError, AttributeError):
                        log("error", "Local model unavailable or invalid response")
                        plan, tokens = "stop", None
                if plan == "stop":
                    stopped = True
                    break
                retries += 1
                log("retry", f"Retry plan · {plan}")
            if stopped:
                log("halt", "Paused for review · no further writes")
                break
        elapsed = round((time.perf_counter() - start) * 1000, 3)
        # Independent final audit, including baseline. Excluded from runtime.
        matches = db.execute("""SELECT count(*) FROM target t JOIN source.customers s
                              ON t.id=s.id AND t.email=s.email AND t.city=s.city""").fetchone()[0]
        written = db.execute("SELECT count(*) FROM target").fetchone()[0]
        status = "Paused" if stopped else "Failed audit" if matches != 1000 else (
            "Recovered" if retries else "Passed")
        return dict(status=status, scenario=scenario, guarded=guarded, fault_batch=fault_batch,
                    model=model, matches=matches, corrupt=written-matches, missing=1000-written,
                    detected=detected, retries=retries, tokens=tokens, ms=elapsed, events=events)


def benchmark(scenarios=("clean","swap","omit","persistent"), batches=range(1, 11)):
    results = []
    for guarded in (False, True):
        runs = [migrate(case, guarded, batch) for case in scenarios for batch in batches]
        results.append(dict(guarded=guarded, total=len(runs),
                            completed=sum(r["matches"] == 1000 for r in runs),
                            detected=sum(bool(r["detected"]) for r in runs),
                            false_alarms=sum(bool(r["detected"]) for r in runs if r["scenario"] == "clean"),
                            recovered=sum(r["status"] == "Recovered" for r in runs),
                            paused=sum(r["status"] == "Paused" for r in runs),
                            corrupt=sum(r["corrupt"] for r in runs),
                            missing=sum(r["missing"] for r in runs),
                            mean_ms=round(sum(r["ms"] for r in runs)/len(runs), 3),
                            tokens=sum(r["tokens"] for r in runs)))
    return results

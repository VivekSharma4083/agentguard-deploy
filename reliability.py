"""Observed-prefix estimates for retry budgets. Never calls a user's tools."""
from collections import Counter
from math import ceil


def replay_attempts(events):
    """Newest first. Keep only complete, contiguous step histories.

    Replay a ceiling independently per step, conditional on that step starting.
    A budget that permits another unobserved attempt has an unknown outcome.
    """
    groups = {}
    for event in events:
        groups.setdefault((event["run_key"], event["step_key"]), []).append(event)
    budgets = [dict(retries=n, accepted=0, blocked=0, unknown=0, skipped=0,
                    lost_recoveries=0) for n in range(3)]
    total = first_pass = recovered = blocked = execution_only = incomplete = 0
    reasons = Counter()
    durations = []
    examples = []
    for (run, step), group in groups.items():
        trail = list(reversed(group))
        last = trail[-1]
        n = last["attempt"]
        if (last["phase"] not in {"blocked","passed","recovered"}
                or len(trail) != 2*n
                or any(e["attempt"] != i//2+1 or e["phase"] !=
                       ("started" if i%2 == 0 else last["phase"] if i == len(trail)-1 else "retry")
                       for i,e in enumerate(trail))):
            incomplete += 1
            continue
        total += 1
        accepted = last["phase"] != "blocked"
        first_pass += int(accepted and n == 1)
        recovered += int(accepted and n > 1)
        blocked += int(not accepted)
        execution_only += int(last["check_type"] == "execution")
        durations.append(max(0,last["event_time"]-trail[0]["event_time"]))
        if trail[1]["reason"]:
            reasons[trail[1]["reason"]] += 1
        outcomes = []
        for row in budgets:
            maximum = row["retries"] + 1
            if maximum < n:
                outcome = "blocked"
                row["skipped"] += n - maximum
                row["lost_recoveries"] += int(accepted)
            elif accepted:
                outcome = "accepted"
            elif maximum > n and last["safe"] and last["reason"] not in {"deadline", "paused"}:
                outcome = "unknown"
            else:
                outcome = "blocked"
            row[outcome] += 1
            outcomes.append(outcome)
        if len(examples) < 20 and (not accepted or n > 1):
            examples.append(dict(run=run,step=step,label=last["label"],observed=last["phase"],
                                 outcomes=outcomes,attempts=n))
    return dict(total=total,first_pass=first_pass,recovered=recovered,blocked=blocked,
                execution_only=execution_only,incomplete=incomplete,events=len(events),
                p95_ms=sorted(durations)[ceil(.95*total)-1] if total else None,
                reasons=dict(reasons.most_common()),budgets=budgets,examples=examples)

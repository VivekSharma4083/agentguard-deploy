CREATE TABLE IF NOT EXISTS live_agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    digest TEXT UNIQUE,
    state TEXT NOT NULL,
    retries INTEGER NOT NULL CHECK (retries BETWEEN 0 AND 2),
    created BIGINT NOT NULL,
    seen BIGINT,
    passed BIGINT NOT NULL DEFAULT 0,
    failed BIGINT NOT NULL DEFAULT 0,
    recovered BIGINT NOT NULL DEFAULT 0,
    blocked BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS live_events (
    id BIGSERIAL PRIMARY KEY,
    agent TEXT NOT NULL REFERENCES live_agents(id),
    run_key TEXT NOT NULL,
    step_key TEXT NOT NULL,
    label TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    phase TEXT NOT NULL,
    safe INTEGER NOT NULL,
    check_type TEXT NOT NULL,
    event_time BIGINT NOT NULL,
    deadline BIGINT NOT NULL,
    elapsed BIGINT,
    reason TEXT NOT NULL,
    fields TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS live_feed ON live_events(agent,id DESC);
CREATE INDEX IF NOT EXISTS live_run ON live_events(agent,run_key,id DESC);
CREATE INDEX IF NOT EXISTS live_step ON live_events(agent,run_key,step_key,id DESC);
-- Keep the dashboard deadline check independent of the historical event count.
CREATE TABLE IF NOT EXISTS live_waits (
    agent TEXT NOT NULL REFERENCES live_agents(id),
    run_key TEXT NOT NULL,
    label TEXT NOT NULL,
    deadline BIGINT NOT NULL,
    PRIMARY KEY (agent, run_key)
);
CREATE INDEX IF NOT EXISTS live_deadline ON live_waits(deadline);

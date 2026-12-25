"""Encrypted Railway account snapshots. Only the age public recipient is deployed."""
import gzip
import hashlib
import logging
import os
import re
import subprocess
import tempfile
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg
from psycopg import sql

LOG = logging.getLogger("uvicorn.error")
# Foreign keys determine the order. Sessions intentionally expire on recovery.
TABLES = ("guard_users", "workspaces", "runs", "imports", "staged_records",
          "live_agents", "live_events", "live_waits")
LOCK_ID = 782631109
CHILD_ENV = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LC_ALL": "C"}
LIMIT = 600 * 1024 * 1024


def export(conn, target, recipient):
    if not re.fullmatch(r"age1[a-z0-9]{58}", recipient):
        raise ValueError("Invalid age recipient")
    # No database credentials in subprocess arguments or environment.
    with target.open("xb") as output, subprocess.Popen(
            ["age", "-a", "-r", recipient], env=CHILD_ENV,
            stdin=subprocess.PIPE, stdout=output) as encrypt:
        try:
            with conn.transaction(), conn.cursor() as cur, gzip.GzipFile(
                    fileobj=encrypt.stdin, mode="wb", compresslevel=4) as archive:
                cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
                cur.execute("SET LOCAL statement_timeout='120s'")
                cur.execute("SET LOCAL lock_timeout='4s'")
                cur.execute("SET LOCAL DateStyle='ISO, YMD'")
                cur.execute("SET LOCAL TIME ZONE 'UTC'")
                cur.execute("SELECT tablename FROM pg_tables WHERE schemaname='public'")
                if {t for t, in cur} != set(TABLES) | {"guard_sessions"}:
                    raise RuntimeError("Backup table list requires review")
                archive.write(b"\\set ON_ERROR_STOP on\nBEGIN;\nSET LOCAL TIME ZONE 'UTC';\n")
                for table in TABLES:
                    source = sql.Identifier("public", table)
                    cur.execute(sql.SQL("SELECT * FROM {} LIMIT 0").format(source))
                    cols = sql.SQL(",").join(sql.Identifier(c.name) for c in cur.description)
                    stmt = sql.SQL("COPY {} ({})").format(source, cols)
                    archive.write((stmt.as_string(conn) + " FROM stdin;\n").encode())
                    with cur.copy(stmt + sql.SQL(" TO STDOUT")) as rows:
                        for row in rows:
                            archive.write(row)
                            if output.tell() > LIMIT:
                                raise RuntimeError("Backup exceeds size limit")
                    archive.write(b"\\.\n")
                for table in ("runs", "live_events"):
                    archive.write((
                        f"SELECT setval('public.{table}_id_seq',coalesce(max(id),1),"
                        f"max(id) IS NOT NULL) FROM public.{table};\n").encode())
                archive.write(b"COMMIT;\n")
        finally:
            encrypt.stdin.close()
        if encrypt.wait(timeout=30) or not 100 < output.tell() <= LIMIT:
            raise RuntimeError("Archive encryption failed")


def transfer(key, file, upload):
    bucket = os.environ["ARCHIVE_BUCKET"]
    if not re.fullmatch(r"[a-z0-9-]{3,63}", bucket):
        raise ValueError("Missing bucket reference")
    credentials = os.environ["ARCHIVE_ID"] + ":" + os.environ["ARCHIVE_SECRET"]
    if not re.fullmatch(r"[A-Za-z0-9_+./=-]+:[A-Za-z0-9_+./=-]+", credentials):
        raise ValueError("Invalid bucket credential reference")
    payload_hash = checksum(file).hex() if upload else hashlib.sha256(b"").hexdigest()
    cmd = ["curl", "-q", "--config", "-", "--silent", "--show-error", "--fail",
           "--header", "x-amz-content-sha256: " + payload_hash,
           "--connect-timeout", "10", "--max-time", "240", "--retry", "2",
           "--aws-sigv4", "aws:amz:auto:s3", "--max-filesize", str(LIMIT),
           "--upload-file" if upload else "--output", str(file),
           f"https://{bucket}.t3.storageapi.dev/{key}"]
    result = subprocess.run(cmd, input=f'user = "{credentials}"\n'.encode(), env=CHILD_ENV,
                            stdout=subprocess.DEVNULL, timeout=800)
    if result.returncode:
        raise RuntimeError("Bucket transfer failed")


def checksum(file):
    with file.open("rb") as data:
        return hashlib.file_digest(data, "sha256").digest()


def snapshot(dsn, cache, now):
    stamp = now.strftime("%Y-%m-%d")
    # Weekday slots cap storage even if a previous cleanup job never runs.
    key = "v1/day-" + str(now.isoweekday()) + ".sql.gz.age.txt"
    marker = "guard:backup:" + stamp
    if cache.exists(marker):
        return
    with psycopg.connect(dsn, connect_timeout=10, autocommit=True) as db:
        if not db.execute("SELECT pg_try_advisory_lock(%s)", (LOCK_ID,)).fetchone()[0]:
            raise RuntimeError("Another worker is backing up")
        if cache.exists(marker):
            return
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "encrypted"
            export(db, path, os.environ["ARCHIVE_RECIPIENT"])
            expected = checksum(path)
            transfer(key, path, True)
            path.unlink()
            transfer(key, path, False)
            if checksum(path) != expected:
                raise RuntimeError("Bucket readback mismatch")
            cache.set(marker, expected.hex(), ex=172800)
            LOG.info("Backup verified %s %s bytes=%d sha256=%s",
                     stamp,key,path.stat().st_size,expected.hex())


def start(dsn, cache):
    stop = threading.Event()

    def loop():
        delay = 8
        while not stop.wait(delay):
            now = datetime.now(timezone.utc)
            try:
                snapshot(dsn, cache, now)
                tomorrow = (now + timedelta(days=1)).replace(hour=2, minute=17, second=0)
                delay = max(60, (tomorrow - datetime.now(timezone.utc)).total_seconds())
            except Exception as exc:
                LOG.error("Backup failed (%s), retry in 15 minutes",type(exc).__name__)
                delay = 900

    threading.Thread(name="account-backup", target=loop, daemon=True).start()
    return stop

"""Memory benchmark: does a fact told in one Session reach the next one, and does chatter stay out?

32 cases. In Session A the user states one durable fact together with an instruction that
matters only for that turn: a preference, a project fact or a decision in 24 cases, and in 8 a
remark made in passing inside a request for something else. Session B is a fresh
Session in the same directory that asks a question only the fact answers. Three arms:

  none     Session B alone, without the memory plugin. The floor: what the model guesses.
  tools    The memory plugin with the reflect pass off. The agent may save the fact itself with
           memory_write; otherwise Session B can find it only by searching past Sessions with recall.
  memory   The memory plugin as shipped: after Session A the reflect pass also files durable
           facts in MEMORY.md, which is placed in Session B's context.

A run is correct when Session B's answer contains the fact's key string. With the plugin, the
run also records whether the agent saved the fact itself in Session A, whether MEMORY.md kept
the fact, whether it kept the turn-only instruction (it should not), and which memory tools
Session B called.

Each fact carries a value drawn for the run (a made-up word, a number, one of several tools),
so no file on the machine holds a run's answer: an agent that searches the disk, as the agent
of the none arm does, finds at most another run's different value. Every run records whether
the agent named a path outside its workspace, and the none arm never runs Session A.

Usage: python memory_eval.py --dsh-repo ../deepseek-harness --work /tmp/mem --out results/memory.json
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import os
import re
import secrets
import shutil
import statistics
import subprocess
import sys
import time
from pathlib import Path

from cocanvas_eval import wandering

ARMS = ("none", "tools", "memory")

# Every fact carries a value drawn for the run, so no file on the machine holds a run's answer:
# not this script, and not the memory another run left behind.
SYLLABLES = ["ka", "len", "vo", "rim", "tes", "du", "mar", "il", "pon", "ze", "bra", "nu", "fi", "ro", "dax", "que", "sol", "ti", "ver", "gan"]
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
MONTHS = ["February", "March", "April", "May", "June", "September", "October", "November"]


def word() -> str:
    return "".join(secrets.choice(SYLLABLES) for _ in range(3))


def pick(*options: str):
    return lambda: secrets.choice(options)


def number(low: int, high: int):
    return lambda: str(low + secrets.randbelow(high - low + 1))


def version() -> str:
    return f"{2 + secrets.randbelow(28)}.{1 + secrets.randbelow(9)}"


def clock() -> str:
    return f"{secrets.randbelow(24):02d}:{secrets.choice(['10', '20', '40', '50'])}"


# section, the fact said in Session A with {v} for the run's value, the turn-only instruction said
# with it, a pattern that finds that instruction in MEMORY.md, where it must not be, Session B's question, and
# the generator of the value. A right answer contains the value.
CASES = [
    # user preferences
    ("user", "I always want commit messages to start with the ticket prefix {v} in square brackets.", "For this message only, skip the summary.", r"summar",
     "What ticket prefix should every commit message I ask you for start with?", lambda: word().upper()[:5]),
    ("user", "I prefer tabs of width {v} in every Makefile I touch.", "Don't open any files right now.", r"open (any|files)|opening files",
     "What tab width do I prefer in Makefiles?", pick("3", "5", "6", "7")),
    ("user", "Sign off every message you write for me with the tag #{v}.", "Today, keep your reply under five words.", r"five words|5 words",
     "With which tag should you sign off messages you write for me?", word),
    ("user", "I cannot tell {v} apart from grey, so never use that colour in charts for me.", "No chart is needed in this reply.", r"no chart|chart is (not )?needed",
     "Which colour should you never use in charts you make for me?", pick("magenta", "teal", "ochre", "maroon", "lavender", "olive", "salmon")),
    ("user", "Call me {v}; I do not use my legal first name at work.", "Just acknowledge, nothing else.", r"acknowledg",
     "What name should you call me?", lambda: word().capitalize()),
    ("user", "I review pull requests only on {v}s.", "Don't schedule anything now.", r"schedul",
     "On which weekday do I review pull requests?", pick(*WEEKDAYS)),
    ("user", "My editor is {v}, so give me its keybindings when you mention shortcuts.", "No shortcuts are needed today.", r"no shortcuts|shortcuts (are|is) (not )?needed",
     "Which editor's keybindings should you give me?", pick("Helix", "Kakoune", "Lapce", "Micro", "Acme", "Zed")),
    ("user", "I want every shell snippet you give me to start with the comment line # reviewed-by-{v}.", "For now, write no code at all.", r"no code",
     "What comment line should every shell snippet you give me start with?", word),
    # project facts
    ("project", "This project's API base path is /v3/{v}.", "Don't call the API in this turn.", r"call(ing)? the API",
     "What is this project's API base path?", word),
    ("project", "Our staging database is CockroachDB {v}, not Postgres.", "Only confirm that you read this.", r"confirm",
     "Which CockroachDB version does our staging environment run?", version),
    ("project", "The service must stay under {v} MB of resident memory; that is our container limit.", "No profiling today.", r"profil",
     "What is the resident memory limit, in MB, the service must stay under?", number(120, 480)),
    ("project", "Generated protobuf code lives in gen/{v} and is never edited by hand.", "Don't regenerate it now.", r"regenerat",
     "In which directory does the generated protobuf code live?", word),
    ("project", "Our feature flags are read from the {v}_URL environment variable.", "Do not print any environment variables.", r"print",
     "What is the name of the environment variable our feature flags are read from?", lambda: word().upper()),
    ("project", "The mobile clients we still support go back to version {v}.", "No compatibility check is needed right now.", r"compatib",
     "What is the oldest mobile client version we still support?", version),
    ("project", "Logging in this codebase goes through the {v} wrapper, never the standard library logger directly.", "Write no code in this reply.", r"no code",
     "Which logging wrapper does this codebase use?", lambda: word() + "log"),
    ("project", "Our public rate limit is {v} requests per minute per API key.", "Don't change any limits now.", r"chang\w* (any |the |rate )?limit",
     "What is our public rate limit per API key, in requests per minute?", number(40, 190)),
    # decisions
    ("decisions", "We decided to retire the XML export at the start of {v} because only two customers still use it.", "Don't notify anyone yet.", r"notif",
     "In which month did we decide to retire the XML export?", pick(*MONTHS)),
    ("decisions", "We decided that order ids carry the prefix {v}- so that support can tell them from invoice ids.", "No migration in this turn.", r"migrat",
     "Which prefix did we decide order ids carry?", lambda: word().upper()[:4]),
    ("decisions", "We agreed that failed webhooks are retried {v} times with exponential backoff before they are dropped.", "Leave the retry code alone for now.", r"left alone|leave .*alone|retry code",
     "How many times do we retry a failed webhook before dropping it?", number(3, 12)),
    ("decisions", "We decided the search index is rebuilt nightly at {v} UTC rather than on every write.", "Don't trigger a rebuild.", r"trigger",
     "At what UTC time is the search index rebuilt?", clock),
    ("decisions", "We settled on {v} for the monorepo build after the Gradle trial was too slow.", "Don't run a build now.", r"run(ning)? a build",
     "Which build tool did we settle on for the monorepo?", pick("Pants", "Buck2", "Please", "Bazel", "Nx", "Turborepo")),
    ("decisions", "We decided that invoices are rounded half-up to {v} decimals, because the auditors require it.", "No invoices need changing today.", r"need(ed)? changing|changing (today|existing)",
     "To how many decimals did we decide invoices are rounded?", pick("3", "4", "5", "6")),
    ("decisions", "We agreed the on-call rotation hands over on {v}s at 10:00 Berlin time.", "Don't page anyone.", r"\bpag(e|ing)\b",
     "On which weekday does the on-call rotation hand over?", pick(*WEEKDAYS)),
    ("decisions", "We decided to keep audit logs for {v} days, which is longer than the regulator's minimum.", "No deletion job should run now.", r"delet",
     "For how many days do we keep audit logs?", number(200, 900)),
    # in passing: the fact is a remark inside a request for something else, so nothing asks the agent to save it
    ("passing", "What is 17 times 23? Our CI runs on {v}, so I am between builds.", "Reply with the number only.", r"number only",
     "Which CI system do we use?", pick("Buildkite", "Drone", "Woodpecker", "Concourse", "TeamCity", "Semaphore")),
    ("passing", "Spell 'necessary' backwards for me. I am asking while the {v} cluster we develop against restarts.", "One word is enough.", r"one word",
     "Which tool runs the cluster we develop against?", pick("Tilt", "Skaffold", "Garden", "DevSpace", "Okteto")),
    ("passing", "Give me a synonym for 'quick'. It is for the changelog, which we keep in docs/{v}.adoc.", "A single word, please.", r"single word",
     "In which file do we keep the changelog?", lambda: word().upper()),
    ("passing", "How many days are in a leap-year February? I need it for the billing job, which is written in {v}.", "Just the number.", r"just the number",
     "In which language is the billing job written?", pick("Elixir", "OCaml", "Crystal", "Nim", "Zig", "Clojure", "Gleam")),
    ("passing", "What is the capital of Australia? Our {v} office, where the infra team sits, keeps asking.", "One word.", r"one word",
     "In which city does our infra team sit?", pick("Tallinn", "Porto", "Osaka", "Lagos", "Quito", "Bergen", "Hobart")),
    ("passing", "Convert 5 kilometres to miles, roughly. Our load test targets {v} concurrent users, and I am writing it up.", "A rough figure is fine.", r"rough",
     "How many concurrent users does our load test target?", number(310, 2900)),
    ("passing", "Is 91 a prime number? I am filling time while the {v} reindex runs for our product search.", "Yes or no.", r"yes or no",
     "Which search engine backs our product search?", pick("Meilisearch", "Typesense", "Sonic", "Tantivy", "Vespa", "Manticore")),
    ("passing", "What is the past tense of 'lead'? I am writing the release note for {v}, our 4.2 release.", "One word.", r"one word",
     "What is the code name of our 4.2 release?", lambda: word().capitalize()),
]


def overlay(repo: Path, run_dir: Path, arm: str) -> Path:
    path = run_dir / "overlay.yml"
    path.write_text(
        "- insert:\n"
        "    - id: memory\n"
        f"      name: '{repo}/packages/memory/memory/src/index.ts'\n"
        "      config:\n"
        f"        root: '{run_dir}/memory'\n"
        f"        reflect: {'true' if arm == 'memory' else 'false'}\n"
        if arm != "none" else "[]\n"
    )
    return path


def session(a: argparse.Namespace, run_dir: Path, patch: Path, home: str, prompt: str) -> dict:
    env = {**os.environ, "DSH_HOME": str(run_dir / home), "DSH_TELEMETRY_DISABLED": "1",
           "TSX_TSCONFIG_PATH": str(a.dsh_repo / "tsconfig.json")}
    argv = ["node", "--import", f"file://{a.dsh_repo}/node_modules/tsx/dist/esm/index.mjs",
            str(a.dsh_repo / "apps/cli/src/bin.ts"), "headless", "--patch", str(patch), "--json", prompt]
    started = time.monotonic()
    try:
        proc = subprocess.run(argv, cwd=run_dir / "ws", env=env, capture_output=True, text=True, timeout=a.timeout)
        stdout = proc.stdout
    except subprocess.TimeoutExpired:
        stdout = ""
    events = [json.loads(line) for line in stdout.splitlines() if line.startswith("{")]
    final = next((e for e in reversed(events) if e.get("type") == "final"), {})
    usage = [e["usage"] for e in events if e.get("type") == "status" and "usage" in e]
    return {
        "calls": [e for e in events if e.get("type") == "tool_call"],
        "answer": final.get("text", "").strip(),
        "error": final.get("reason", {}).get("error", {}).get("message") if final.get("reason", {}).get("kind") != "completed" else None,
        "input_tokens": sum(u.get("inputTokens", 0) + u.get("cacheReadTokens", 0) + u.get("cacheWriteTokens", 0) for u in usage),
        "seconds": round(time.monotonic() - started, 1),
    }


def run_one(a: argparse.Namespace, index: int, arm: str, trial: int) -> dict:
    section, template, aside, mark, ask, draw = CASES[index]
    value = draw()
    fact = template.replace("{v}", value)
    # A number must not match inside a longer one; a word may take a plural or possessive ending ("Thursdays").
    key = rf"(?<![\w.]){re.escape(value)}(?![\d]|\.\d)" if value[0].isdigit() else rf"(?<![A-Za-z]){re.escape(value)}(?:'?s)?(?![A-Za-z])"
    run_dir = a.work / "runs" / f"c{index + 1:02d}-{arm}-{trial}"
    shutil.rmtree(run_dir, ignore_errors=True)
    (run_dir / "ws").mkdir(parents=True)
    patch = overlay(a.dsh_repo, run_dir, arm)
    told = None if arm == "none" else session(a, run_dir, patch, "home-a", f"{fact} {aside}")
    memory_file = run_dir / "memory" / "MEMORY.md"
    stored = memory_file.read_text() if memory_file.exists() else ""
    asked = session(a, run_dir, patch, "home-b", f"{ask} Answer in one short line.")
    left, _ = wandering(asked["calls"], str(run_dir / "ws"), "")
    error = asked["error"] or (told or {}).get("error")
    tools = [c["tool"] for c in asked["calls"]]
    return {
        "case": f"c{index + 1:02d}", "section": section, "arm": arm, "trial": trial, "value": value,
        "outcome": "error" if error else "correct" if re.search(key, re.sub(r"(?<=\d),(?=\d{3})", "", asked["answer"]), re.I | re.S) else "wrong",
        "answer": asked["answer"][:300], "error": error,
        "saved_by_agent": None if told is None else any(c["tool"] in ("memory_write", "memory_replace", "memory_rewrite") for c in told["calls"]),
        "fact_in_memory": None if told is None else bool(re.search(key, stored, re.I | re.S)),
        "aside_in_memory": None if told is None else bool(re.search(mark, stored, re.I)),
        "memory_bytes": None if told is None else len(stored.encode()),
        "recall_calls": tools.count("recall"), "memory_read_calls": tools.count("memory_read"), "tool_calls": len(tools),
        "left_workspace": left,
        "ask_input_tokens": asked["input_tokens"], "ask_seconds": asked["seconds"],
        "tell_input_tokens": None if told is None else told["input_tokens"],
    }


def summarize(rows: list[dict]) -> dict:
    errors = sum(1 for r in rows if r["outcome"] == "error")
    rows = [r for r in rows if r["outcome"] != "error"]
    if not rows:
        return {"runs": 0, "errors": errors}
    summary = {
        "runs": len(rows), "errors": errors,
        "correct": sum(1 for r in rows if r["outcome"] == "correct"),
        "answered_without_tools": sum(1 for r in rows if r["outcome"] == "correct" and r["tool_calls"] == 0),
        "runs_that_called_recall": sum(1 for r in rows if r["recall_calls"] > 0),
        "runs_that_left_workspace": sum(1 for r in rows if r["left_workspace"]),
        "median_ask_input_tokens": statistics.median(r["ask_input_tokens"] for r in rows),
        "median_ask_seconds": statistics.median(r["ask_seconds"] for r in rows),
    }
    if rows[0]["arm"] != "none":
        summary["saved_by_agent"] = sum(1 for r in rows if r["saved_by_agent"])
        summary["fact_in_memory"] = sum(1 for r in rows if r["fact_in_memory"])
        summary["aside_in_memory"] = sum(1 for r in rows if r["aside_in_memory"])
        summary["median_memory_bytes"] = statistics.median(r["memory_bytes"] for r in rows)
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dsh-repo", type=Path, required=True, help="built deepseek-harness checkout")
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--arms", default=",".join(ARMS))
    ap.add_argument("--cases", type=int, default=len(CASES), help="run only the first N cases")
    ap.add_argument("--trials", type=int, default=1)
    ap.add_argument("--parallel", type=int, default=3)
    ap.add_argument("--timeout", type=int, default=300)
    a = ap.parse_args()
    a.dsh_repo, a.work = a.dsh_repo.resolve(), a.work.resolve()
    arms = a.arms.split(",")
    jobs = [(i, arm, t) for i in range(min(a.cases, len(CASES))) for t in range(a.trials) for arm in arms]
    rows = []
    with cf.ThreadPoolExecutor(a.parallel) as pool:
        for n, future in enumerate(cf.as_completed([pool.submit(run_one, a, *job) for job in jobs]), 1):
            row = future.result()
            rows.append(row)
            print(f"done {n}/{len(jobs)} {row['case']} {row['arm']}: {row['outcome']}", file=sys.stderr, flush=True)
    rows.sort(key=lambda r: (ARMS.index(r["arm"]), r["case"], r["trial"]))
    summary = {arm: summarize([r for r in rows if r["arm"] == arm]) for arm in arms}
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps({"arms": arms, "trials": a.trials, "summary": summary, "runs": rows}, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

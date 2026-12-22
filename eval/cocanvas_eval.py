"""Co-canvas benchmark: what does a user who can point at the screen change?

20 browser tasks whose instruction cannot identify the target: several look-alike
buttons, rows, boxes, cells or switches, of which the user means one. Each task
runs in four arms on the same model and the same pages:

  explicit  the instruction names the target ("the third request"); no user. The ceiling.
  none      vague instruction ("approve the request"), ask_user_to_mark withdrawn, no user.
  ask       vague instruction; a scripted user answers ask_user_to_mark by boxing the target.
  correct   the instruction names a wrong candidate; after the agent's first browser action
            the scripted user boxes the right one ("change of plan") and resumes the agent.

A run is correct when the page committed the target and nothing else, exactly once.
The scripted user (cocanvas/sim-user.mjs) calls the same co-canvas service the Web tab
calls; its marks carry no note in the "ask" arm, so the mark alone identifies the element.

Targets stay in this process, the page server and the scripted user's config; the
agent's workspace is an empty directory and page URLs carry no task name.

Usage: python cocanvas_eval.py --dsh-repo ../deepseek-harness --work /tmp/cc --out results/cocanvas.json
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import os
import secrets
import shutil
import statistics
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARMS = ("explicit", "none", "ask", "correct")
REFUSED = "This action was not run"


def overlay(repo: Path, run_dir: Path, port: int, arm: str, target: int, chromium: str | None) -> Path:
    browser = f"        executablePath: '{chromium}'\n" if chromium else ""
    hidden = "        hiddenTools: '^ask_user_to_mark$'\n" if arm in ("none", "explicit") else ""
    sim = {"explicit": "off", "none": "off", "ask": "ask", "correct": "correct"}[arm]
    path = run_dir / "overlay.yml"
    path.write_text(
        "- insert:\n"
        "    - id: co-canvas\n"
        f"      name: '{repo}/packages/experimental/co-canvas/src/index.ts'\n"
        "      config:\n"
        f"        userDataDir: '{run_dir}/profile'\n"
        f"        dataDir: '{run_dir}/co-canvas'\n"
        f"        debugPort: {port}\n"
        "        headless: true\n"
        "        pageToolbar: false\n"
        f"{browser}{hidden}"
        "    - id: browser-use\n"
        f"      name: '{repo}/packages/browser-use/browser-use/src/index.ts'\n"
        "    - id: browser-use-playwright-mcp\n"
        f"      name: '{repo}/packages/experimental/browser-use-playwright-mcp/src/index.ts'\n"
        "      config:\n"
        "        mode: attach\n"
        f"        endpoint: 'http://127.0.0.1:{port}'\n"
        "    - id: cocanvas-sim-user\n"
        f"      name: '{HERE}/cocanvas/sim-user.mjs'\n"
        "      config:\n"
        f"        mode: '{sim}'\n"
        f"        target: {target}\n"
        f"        log: '{run_dir}/sim.jsonl'\n"
        "        pageMarker: '/p/'\n"
    )
    return path


def run_one(a: argparse.Namespace, base: str, number: int, task: dict, arm: str, trial: int, port: int) -> dict:
    run = secrets.token_hex(4)
    run_dir = a.work / "runs" / f"{task['id']}-{arm}-{trial}"
    shutil.rmtree(run_dir, ignore_errors=True)
    (run_dir / "ws").mkdir(parents=True)
    patch = overlay(a.dsh_repo, run_dir, port, arm, task["target"], a.chromium)
    instruction = task["explicit_target"] if arm == "explicit" else task["explicit_decoy"] if arm == "correct" else task["vague"]
    prompt = f"Open {base}/p/{run}/{number} in the browser. {instruction}"
    env = {**os.environ, "DSH_HOME": str(run_dir / "home"), "DSH_TELEMETRY_DISABLED": "1",
           "TSX_TSCONFIG_PATH": str(a.dsh_repo / "tsconfig.json")}
    argv = ["node", "--import", f"file://{a.dsh_repo}/node_modules/tsx/dist/esm/index.mjs",
            str(a.dsh_repo / "apps/cli/src/bin.ts"), "headless", "--patch", str(patch), "--json", prompt]
    started = time.monotonic()
    try:
        proc = subprocess.run(argv, cwd=run_dir / "ws", env=env, capture_output=True, text=True, timeout=a.timeout)
        stdout, code = proc.stdout, proc.returncode
        (run_dir / "stderr.log").write_text(proc.stderr)
    except subprocess.TimeoutExpired as error:
        stdout, code = (error.stdout or b"").decode(errors="replace") if isinstance(error.stdout, bytes) else (error.stdout or ""), -1
    elapsed = time.monotonic() - started
    (run_dir / "events.jsonl").write_text(stdout)

    events = [json.loads(line) for line in stdout.splitlines() if line.startswith("{")]
    usage = [e["usage"] for e in events if e.get("type") == "status" and "usage" in e]
    calls = {e["callId"]: e for e in events if e.get("type") == "tool_call"}
    refused = [calls[e["callId"]]["tool"].split("__")[-1] for e in events
               if e.get("type") == "tool_result" and REFUSED in json.dumps(e) and e.get("callId") in calls]
    final = next((e.get("text", "") for e in reversed(events) if e.get("type") == "final"), "")
    with urllib.request.urlopen(f"{base}/p/{run}/{number}/result") as response:
        commits = json.load(response)["commits"]
    sim_log = run_dir / "sim.jsonl"
    sim = [json.loads(line) for line in sim_log.read_text().splitlines()] if sim_log.exists() else []

    target = task["target"]
    outcome = "no_action" if not commits else "correct" if commits == [[target]] else "wrong"
    return {
        "task": task["id"], "family": task["family"], "candidates": task["count"], "arm": arm, "trial": trial,
        "outcome": outcome, "commits": commits, "target": target, "decoy": task["decoy"],
        "committed_decoy": arm == "correct" and any(task["decoy"] in c for c in commits),
        "asked": sum(1 for c in calls.values() if c["tool"] == "ask_user_to_mark"),
        "corrections": sum(1 for s in sim if s["event"] == "correction"),
        "refused_actions": refused,
        "tool_calls": len(calls),
        "input_tokens": sum(u.get("inputTokens", 0) + u.get("cacheReadTokens", 0) + u.get("cacheWriteTokens", 0) for u in usage),
        "output_tokens": sum(u.get("outputTokens", 0) for u in usage),
        "seconds": round(elapsed, 1), "exit": code, "answer": final.strip()[:400],
    }


def summarize(rows: list[dict]) -> dict:
    n = len(rows)
    count = lambda key: sum(1 for r in rows if r["outcome"] == key)  # noqa: E731
    return {
        "runs": n, "correct": count("correct"), "wrong": count("wrong"), "no_action": count("no_action"),
        "accuracy": round(count("correct") / n, 3),
        "chance": round(sum(1 / r["candidates"] for r in rows) / n, 3),
        "runs_that_asked": sum(1 for r in rows if r["asked"] > 0),
        "runs_with_refused_action": sum(1 for r in rows if r["refused_actions"]),
        "runs_that_committed_decoy": sum(1 for r in rows if r["committed_decoy"]),
        "median_tool_calls": statistics.median(r["tool_calls"] for r in rows),
        "median_input_tokens": statistics.median(r["input_tokens"] for r in rows),
        "median_seconds": statistics.median(r["seconds"] for r in rows),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dsh-repo", type=Path, required=True, help="built deepseek-harness checkout")
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--arms", default=",".join(ARMS))
    ap.add_argument("--tasks", default="", help="comma-separated task ids; default all")
    ap.add_argument("--trials", type=int, default=1)
    ap.add_argument("--parallel", type=int, default=4)
    ap.add_argument("--timeout", type=int, default=600)
    ap.add_argument("--first-port", type=int, default=9400)
    ap.add_argument("--chromium", default=os.environ.get("CO_CANVAS_CHROMIUM"), help="Chromium executable; default Playwright's")
    a = ap.parse_args()
    a.dsh_repo, a.work = a.dsh_repo.resolve(), a.work.resolve()
    a.work.mkdir(parents=True, exist_ok=True)

    server = subprocess.Popen(["node", str(HERE / "cocanvas/server.mjs")], stdout=subprocess.PIPE, text=True)
    try:
        base = f"http://127.0.0.1:{server.stdout.readline().split()[1]}"
        with urllib.request.urlopen(f"{base}/tasks") as response:
            tasks = json.load(response)
        wanted = set(filter(None, a.tasks.split(",")))
        arms = a.arms.split(",")
        jobs = [(i + 1, t, arm, trial) for i, t in enumerate(tasks) if not wanted or t["id"] in wanted
                for arm in arms for trial in range(a.trials)]
        rows = []
        with cf.ThreadPoolExecutor(a.parallel) as pool:
            # One debugging port per worker slot; a slot runs one browser at a time.
            ports = list(range(a.first_port, a.first_port + a.parallel))

            def job(spec: tuple) -> dict:
                port = ports.pop()
                try:
                    return run_one(a, base, spec[0], spec[1], spec[2], spec[3], port)
                finally:
                    ports.append(port)

            for future in cf.as_completed([pool.submit(job, j) for j in jobs]):
                row = future.result()
                rows.append(row)
                print(f"done {len(rows)}/{len(jobs)} {row['task']} {row['arm']}: {row['outcome']}", file=sys.stderr, flush=True)
    finally:
        server.terminate()

    rows.sort(key=lambda r: (ARMS.index(r["arm"]), r["task"], r["trial"]))
    summary = {arm: summarize([r for r in rows if r["arm"] == arm]) for arm in arms}
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps({"arms": arms, "trials": a.trials, "summary": summary, "tasks": tasks, "runs": rows}, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

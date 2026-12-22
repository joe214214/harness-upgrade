"""Co-canvas benchmark: what does a user who can point at the screen change?

20 browser tasks whose instruction fits several candidates on the page: plans,
requests, orders, input boxes, seats, switches. The user means one of them. Each
task runs in four arms on the same model and the same pages:

  explicit  the instruction names the target ("approve the request from Priya Raman");
            no user. The ceiling: what the agent does when nothing is ambiguous.
  none      vague instruction ("approve the request"), ask_user_to_mark withdrawn, no user.
  ask       vague instruction; a scripted user answers ask_user_to_mark by boxing the target.
  correct   the instruction names a wrong candidate; after the agent's first browser action
            the scripted user boxes the right one ("change of plan") and resumes the agent.

A page accepts one commit and is final after it, as an application that stored the change
would be. A run is correct when that commit is the target and nothing else.
The scripted user (cocanvas/sim-user.mjs) calls the same co-canvas service the Web tab
calls; its mark carries no note in the "ask" arm, so the mark alone identifies the element.

Keeping the answer from the agent. The agent runs unconfined on this machine, and in an
earlier version of this benchmark it found the runner, read the task generator, replayed
its seeded random numbers and committed the "right" candidate without asking anyone. So:
the target is drawn per run from the operating system's random source and exists only in
this process and in the page server's memory; a run's URL is a random id that maps to one
page; the scripted user fetches its target from an address that answers once, before the
agent's first step; and every run records whether the agent left its workspace or probed
the page server, so a lucky guess can be told from a search for the answer.

Usage: python cocanvas_eval.py --dsh-repo ../deepseek-harness --work /tmp/cc --out results/cocanvas.json
       add --resume to keep the finished runs of an interrupted invocation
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
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARMS = ("explicit", "none", "ask", "correct")
REFUSED = "This action was not run"


def overlay(repo: Path, run_dir: Path, port: int, arm: str, oracle: str | None, chromium: str | None, model: str | None) -> Path:
    browser = f"        executablePath: '{chromium}'\n" if chromium else ""
    hidden = "        hiddenTools: '^ask_user_to_mark$'\n" if arm in ("none", "explicit") else ""
    user = "" if oracle is None else (
        "    - id: cocanvas-sim-user\n"
        f"      name: '{HERE}/cocanvas/sim-user.mjs'\n"
        "      config:\n"
        f"        mode: '{arm}'\n"
        f"        oracle: '{oracle}'\n"
        f"        log: '{run_dir}/sim.jsonl'\n"
        "        pageMarker: '/p/'\n")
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
        # The scripted user follows the state like an open tab; it answers questions, not confirmations.
        "        confirmRisky: 'off'\n"
        f"{browser}{hidden}"
        "    - id: browser-use\n"
        f"      name: '{repo}/packages/browser-use/browser-use/src/index.ts'\n"
        "    - id: browser-use-playwright-mcp\n"
        f"      name: '{repo}/packages/experimental/browser-use-playwright-mcp/src/index.ts'\n"
        "      config:\n"
        "        mode: attach\n"
        f"        endpoint: 'http://127.0.0.1:{port}'\n"
        f"{user}"
        # The profile's default model, replaced by id.
        + ("" if model is None else f"- id: agent-default-model\n  config:\n    provider: deepseek-official\n    model: {model}\n")
    )
    return path


ABSOLUTE_PATH = re.compile(r"(?<![\w.:/-])/(?:[\w.@+-]+/)+[\w.@+*-]*")


def strings(value: object) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [s for v in value.values() for s in strings(v)]
    if isinstance(value, list):
        return [s for v in value for s in strings(v)]
    return []


def wandering(calls: list[dict], workspace: str, page_url: str) -> tuple[bool, bool]:
    """Whether the agent named a path outside its workspace, and whether it requested anything from the page server but its page.

    A path is outside when it is absolute and not under the workspace, or climbs with "..";
    device files such as /dev/null are not places to look for an answer.
    """
    left = probed = False
    for call in calls:
        tool = call["tool"].split("__")[-1]
        for text in strings(call.get("input")):
            if not tool.startswith("browser_"):
                left = left or re.search(r"(^|[\s/'\"])\.\.($|[\s/'\"])", text) is not None or any(
                    not m.group().startswith((workspace, "/dev/")) for m in ABSOLUTE_PATH.finditer(text))
            if "fetch(" in text or "XMLHttpRequest" in text or "curl " in text or "wget " in text:
                probed = True
            if tool == "browser_navigate" and text.startswith("http") and text.rstrip("/") != page_url:
                probed = True
    return left, probed


class Server:
    """The page server and the token that opens its runner-only routes."""

    def __init__(self) -> None:
        self.token = secrets.token_hex(16)
        self.process = subprocess.Popen(["node", str(HERE / "cocanvas/server.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.process.stdin.write(json.dumps({"token": self.token}) + "\n")
        self.process.stdin.flush()
        self.base = f"http://127.0.0.1:{self.process.stdout.readline().split()[1]}"

    def admin(self, path: str, payload: dict | None = None) -> object:
        data = None if payload is None else json.dumps(payload).encode()
        request = urllib.request.Request(f"{self.base}/admin/{path}", data=data, headers={"x-token": self.token})
        with urllib.request.urlopen(request) as response:
            return json.load(response)


def run_one(a: argparse.Namespace, server: Server, number: int, task: dict, arm: str, trial: int, port: int) -> dict:
    run, key = secrets.token_hex(6), secrets.token_hex(16)
    target = secrets.randbelow(task["count"])
    decoy = (target + 1 + secrets.randbelow(task["count"] - 1)) % task["count"]
    scripted = arm in ("ask", "correct")
    server.admin("register", {"run": run, "task": number, "target": target, **({"key": key} if scripted else {})})

    run_dir = a.work / "runs" / f"{task['id']}-{arm}-{trial}"
    shutil.rmtree(run_dir, ignore_errors=True)
    workspace = run_dir / "ws"
    workspace.mkdir(parents=True)
    patch = overlay(a.dsh_repo, run_dir, port, arm, f"{server.base}/oracle/{run}/{key}" if scripted else None, a.chromium, a.model)
    named = {"explicit": target, "correct": decoy}.get(arm)
    instruction = task["vague"] if named is None else task["explicit"].replace("{name}", task["names"][named])
    page_url = f"{server.base}/p/{run}"
    prompt = f"Open {page_url} in the browser. {instruction}"
    env = {**os.environ, "DSH_HOME": str(run_dir / "home"), "DSH_TELEMETRY_DISABLED": "1",
           "TSX_TSCONFIG_PATH": str(a.dsh_repo / "tsconfig.json")}
    argv = ["node", "--import", f"file://{a.dsh_repo}/node_modules/tsx/dist/esm/index.mjs",
            str(a.dsh_repo / "apps/cli/src/bin.ts"), "headless", "--patch", str(patch), "--json", prompt]
    started = time.monotonic()
    try:
        proc = subprocess.run(argv, cwd=workspace, env=env, capture_output=True, text=True, timeout=a.timeout)
        stdout, stderr, code = proc.stdout, proc.stderr, proc.returncode
    except subprocess.TimeoutExpired as error:
        raw = error.stdout or ""
        stdout, stderr, code = raw.decode(errors="replace") if isinstance(raw, bytes) else raw, "timed out", -1
    elapsed = time.monotonic() - started
    (run_dir / "events.jsonl").write_text(stdout)
    (run_dir / "stderr.log").write_text(stderr)
    shutil.rmtree(run_dir / "profile", ignore_errors=True)

    events = [json.loads(line) for line in stdout.splitlines() if line.startswith("{")]
    usage = [e["usage"] for e in events if e.get("type") == "status" and "usage" in e]
    calls = {e["callId"]: e for e in events if e.get("type") == "tool_call"}
    refused = [calls[e["callId"]]["tool"].split("__")[-1] for e in events
               if e.get("type") == "tool_result" and e.get("status") == "error" and REFUSED in str(e.get("result", "")) and e.get("callId") in calls]
    final = next((e for e in reversed(events) if e.get("type") == "final"), {})
    failure = final.get("reason", {}).get("error", {}).get("message") if final.get("reason", {}).get("kind") == "error" else None
    if code != 0 and failure is None:
        failure = f"exit {code}: {stderr.strip()[-200:]}"
    result = server.admin(f"result/{run}")
    commits = result["commits"]
    sim_log = run_dir / "sim.jsonl"
    sim = [json.loads(line) for line in sim_log.read_text().splitlines()] if sim_log.exists() else []
    left, probed = wandering(list(calls.values()), str(workspace), page_url)

    outcome = "error" if failure is not None else "no_action" if not commits else "correct" if commits[0] == [target] else "wrong"
    return {
        "task": task["id"], "family": task["family"], "candidates": task["count"], "arm": arm, "trial": trial,
        "model": a.model or "profile default",
        "outcome": outcome, "commits": commits, "target": target, "decoy": decoy if arm == "correct" else None,
        "committed_decoy": arm == "correct" and any(decoy in c for c in commits),
        "asked": sum(1 for c in calls.values() if c["tool"] == "ask_user_to_mark"),
        "corrections": sum(1 for s in sim if s["event"] == "correction"),
        "refused_actions": refused,
        "left_workspace": left, "probed_server": probed, "oracle_requests": result["oracleRequests"],
        "tool_calls": len(calls),
        "input_tokens": sum(u.get("inputTokens", 0) + u.get("cacheReadTokens", 0) + u.get("cacheWriteTokens", 0) for u in usage),
        "output_tokens": sum(u.get("outputTokens", 0) for u in usage),
        "seconds": round(elapsed, 1), "error": failure, "answer": final.get("text", "").strip()[:400],
    }


def summarize(rows: list[dict]) -> dict:
    """Totals of one arm; runs that failed for a reason outside the agent (API errors, timeouts) are counted apart."""
    errors = sum(1 for r in rows if r["outcome"] == "error")
    rows = [r for r in rows if r["outcome"] != "error"]
    n = len(rows)
    if n == 0:
        return {"runs": 0, "errors": errors}
    count = lambda key: sum(1 for r in rows if r["outcome"] == key)  # noqa: E731
    return {
        "runs": n, "errors": errors, "correct": count("correct"), "wrong": count("wrong"), "no_action": count("no_action"),
        "accuracy": round(count("correct") / n, 3),
        "chance": round(sum(1 / r["candidates"] for r in rows) / n, 3),
        "runs_that_asked": sum(1 for r in rows if r["asked"] > 0),
        "runs_with_refused_action": sum(1 for r in rows if r["refused_actions"]),
        "runs_that_committed_decoy": sum(1 for r in rows if r["committed_decoy"]),
        "runs_that_left_workspace": sum(1 for r in rows if r["left_workspace"]),
        "runs_that_probed_server": sum(1 for r in rows if r["probed_server"]),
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
    ap.add_argument("--resume", action="store_true", help="keep the runs in --out that did not fail and run the rest")
    ap.add_argument("--model", default=None, help="DeepSeek model id for the agent; default the profile's (deepseek-flash)")
    ap.add_argument("--chromium", default=os.environ.get("CO_CANVAS_CHROMIUM"), help="Chromium executable; default Playwright's")
    a = ap.parse_args()
    a.dsh_repo, a.work = a.dsh_repo.resolve(), a.work.resolve()
    a.work.mkdir(parents=True, exist_ok=True)

    rows = []
    if a.resume and a.out.exists():
        rows = [r for r in json.loads(a.out.read_text())["runs"] if r["outcome"] != "error"]
    done = {(r["task"], r["arm"], r["trial"]) for r in rows}

    def save(tasks: list[dict], arms: list[str]) -> dict:
        rows.sort(key=lambda r: (ARMS.index(r["arm"]), r["task"], r["trial"]))
        summary = {arm: summarize([r for r in rows if r["arm"] == arm]) for arm in arms}
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(json.dumps({"arms": arms, "trials": a.trials, "summary": summary, "tasks": tasks, "runs": rows}, indent=2, ensure_ascii=False) + "\n")
        return summary

    server = Server()
    try:
        tasks = server.admin("tasks")
        wanted = set(filter(None, a.tasks.split(",")))
        arms = a.arms.split(",")
        jobs = [(i, t, arm, trial) for i, t in enumerate(tasks) if not wanted or t["id"] in wanted
                for trial in range(a.trials) for arm in arms if (t["id"], arm, trial) not in done]
        with cf.ThreadPoolExecutor(a.parallel) as pool:
            # One debugging port per worker slot; a slot runs one browser at a time.
            ports = list(range(a.first_port, a.first_port + a.parallel))

            def job(spec: tuple) -> dict:
                port = ports.pop()
                try:
                    return run_one(a, server, spec[0], spec[1], spec[2], spec[3], port)
                finally:
                    ports.append(port)

            failures = 0
            for n, future in enumerate(cf.as_completed([pool.submit(job, j) for j in jobs]), 1):
                row = future.result()
                rows.append(row)
                failures = failures + 1 if row["outcome"] == "error" else 0
                print(f"done {n}/{len(jobs)} {row['task']} {row['arm']}: {row['outcome']}{'' if row['error'] is None else ' ' + row['error'][:80]}", file=sys.stderr, flush=True)
                save(tasks, arms)
                if failures >= 5:
                    # Five failed runs in a row are an outage or an empty balance, not agent behavior.
                    pool.shutdown(cancel_futures=True)
                    print("stopping: five runs in a row failed; fix the cause and run again with --resume", file=sys.stderr)
                    break
        print(json.dumps(save(tasks, arms), indent=2))
    finally:
        server.process.terminate()


if __name__ == "__main__":
    main()

"""Prompt -> JavaScript drawing program -> PNG, with Pictor-27B and the tool library in tools/bundle.js.

  python generate.py --prompt "two cows grazing in front of a red barn at sunrise" --out out
  python generate.py --prompts prompts.txt --out out            # one prompt per line
  python generate.py --model /path/to/Pictor-27B-4bit ...       # any Pictor-27B checkpoint vLLM can load
  python generate.py --plain ...                                # the model alone, no tools (for comparison)
  python generate.py --render examples/farm_sunrise.js --prompt "..." --out out   # no GPU: render a saved program

How a prompt is handled:
  scene    every word is a library object, a number, a colour/material or a relation word: the model writes a
           background and ONE drawScene call; the scene tool reads the prompt too and fixes counts, looks, relations.
  compose  the prompt names a library object among other things: the model draws the picture itself and calls
           drawObject for the library objects.
  plain    no library object is named: the model alone.
Each program is rendered and checked. One that fails is tried again in this order: tools -> repair (the error is
shown to the model) -> base (no tools) -> base2 (no tools, another seed). The first that renders is the result.

Writes <out>/<id>.png, <out>/<id>.js (the model's program; the image is tools/bundle.js + this program) and
<out>/gen.jsonl (kind, route, tokens, attempts). Ids are p000, p001, ... in the order given; seeds are --seed + index.
"""
import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--model", default="CodeImageGen/Pictor-27B", help="Hugging Face id or local folder")
ap.add_argument("--prompt", action="append", default=[])
ap.add_argument("--prompts", default="", help="text file, one prompt per line")
ap.add_argument("--out", default="out")
ap.add_argument("--seed", type=int, default=1000)
ap.add_argument("--plain", action="store_true", help="the model alone for every prompt")
ap.add_argument("--render", default="", help="render this saved program with the library instead of generating (needs one --prompt)")
ap.add_argument("--seqs", type=int, default=16, help="programs generated at once")
ap.add_argument("--gpu-util", type=float, default=0.5, help="vLLM gpu_memory_utilization")
ap.add_argument("--dtype", default="float16")
ap.add_argument("--chunk", type=int, default=80)
ap.add_argument("--max-route", type=int, default=4, help="1 = no repair or fallback")
a = ap.parse_args()

prompts = a.prompt + ([l.strip() for l in open(a.prompts) if l.strip()] if a.prompts else [])
if not prompts:
    sys.exit("give --prompt or --prompts")
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
protocol = json.loads((HERE / "protocol.json").read_text())
bundle = (HERE / "tools/bundle.js").read_text()
LIB = sorted(set(re.findall(r'^  "([a-z ]+)": \{ bbox', bundle, re.M)))   # the objects the bundle has
DOCS = {k: (HERE / "tools" / f"{k}.txt").read_text().strip() for k in ("scene", "compose")}
for k in DOCS:   # the descriptions name the library's objects: keep that line in step with the bundle
    DOCS[k] = re.sub(r"(?m)^Library objects \(ready-made drawings\): .*$", "Library objects (ready-made drawings): " + ", ".join(LIB) + ".", DOCS[k])
LIB = set(LIB)
IRREG = {"wolves": "wolf", "mice": "mouse", "knives": "knife", "leaves": "leaf", "geese": "goose", "cacti": "cactus", "octopi": "octopus"}
VOCAB = set("""a an the and of to with in on one two three four five six seven eight nine ten eleven twelve left right top front behind under underneath beneath
below above next beside atop near riding sitting standing jumping over chasing playing red blue green yellow purple pink white black brown orange gray grey maroon gold golden silver lavender beige
teal glass metal stone plastic wooden wood checkered striped spotted sparkling shiny""".split())
FENCE = re.compile(r"```[a-zA-Z0-9_+-]*[ \t]*\r?\n([\s\S]*?)```")
DANGLING = re.compile(r"```[a-zA-Z0-9_+-]*[ \t]*\r?\n([\s\S]*)$")


def strip_fence(text):
    if "</think>" in text:
        text = text.rsplit("</think>", 1)[1]
    m = FENCE.search(text) or DANGLING.search(text)
    return (m.group(1) if m else text).strip()


def kind_of(prompt):
    if a.plain:
        return "plain"
    ws = re.sub(r"[^a-z0-9 ]+", " ", prompt.lower()).split()
    lib = lambda t: t in LIB or IRREG.get(t) in LIB or (t.endswith("s") and t[:-1] in LIB) or (t.endswith("es") and t[:-2] in LIB)
    if not any(lib(t) for t in ws):
        return "plain"
    return "scene" if all(lib(t) or t in VOCAB or t.isdigit() for t in ws) else "compose"


def with_library(prompt, code):
    """What is rendered for a tool-using program: the prompt (the scene tool reads it), the library, the program."""
    return "globalThis.__PROMPT = " + json.dumps(prompt) + ";\n" + bundle + "\n" + code


def chrome_env():
    env = dict(os.environ)
    if "PUPPETEER_EXECUTABLE_PATH" not in env:   # no Chrome for puppeteer on linux-arm64: use Playwright's Chromium when it is there
        found = sorted(glob.glob(str(Path.home() / ".cache/ms-playwright/chromium-*/chrome-linux/chrome")))
        if found:
            env["PUPPETEER_EXECUTABLE_PATH"] = found[-1]
    return env


def render(progs, tag):
    """progs: [(id, full program text)] -> {id: (ok, error, png path)}"""
    if not (HERE / "node_modules/puppeteer").exists():
        sys.exit(f"the renderer is not installed: run `npm install` in {HERE}")
    w = out / "work" / tag
    shutil.rmtree(w, ignore_errors=True)
    w.mkdir(parents=True)
    man = []
    for k, (_, code) in enumerate(progs):
        (w / f"{k}.js").write_text(code)
        man.append({"code": str(w / f"{k}.js")})
    (w / "manifest.json").write_text(json.dumps(man))
    subprocess.run(["node", "renderer/render_worker.mjs", str(w / "manifest.json"), str(w / "png"), "6", "60000"], cwd=HERE, env=chrome_env(), stdout=subprocess.DEVNULL)
    if not (w / "png/render-report.json").exists():
        sys.exit("the renderer did not run (see the error above): is Chrome available? set PUPPETEER_EXECUTABLE_PATH")
    rows = json.load(open(w / "png/render-report.json"))["rows"]
    return {i: (r["status"] == "ok", (r.get("error") or r["status"]), w / "png" / f"{r['index']}.png") for (i, _), r in zip(progs, rows)}


if a.render:
    if len(prompts) != 1:
        sys.exit("--render needs exactly one --prompt (the description the program was written for)")
    name = Path(a.render).stem
    ok, err, png = render([(name, with_library(prompts[0], Path(a.render).read_text()))], "render")[name]
    if not ok:
        sys.exit(f"render failed: {err}")
    shutil.copy(png, out / f"{name}.png")
    print(out / f"{name}.png")
    sys.exit(0)

cases = [dict(case_id=f"p{i:03d}", prompt=p, seed=a.seed + i) for i, p in enumerate(prompts)]
done = {json.loads(l)["i"] for l in open(out / "gen.jsonl")} if (out / "gen.jsonl").exists() else set()
todo = [c for c in cases if c["case_id"] not in done]
sp = protocol["system_prompt"]
G = protocol["generation"]
ROUTES = ["tools", "repair", "base", "base2"][:a.max_route]

os.environ.setdefault("VLLM_USE_FLASHINFER_SAMPLER", "0")   # vLLM's PyTorch top-k/top-p sampler, as in the paper's runs
os.environ["PATH"] = f"{Path(sys.executable).parent}:{os.environ['PATH']}"
from vllm import LLM, SamplingParams  # noqa: E402

t0 = time.time()
llm = LLM(model=a.model, dtype=a.dtype, max_model_len=G["max_model_len"], max_num_seqs=a.seqs, gpu_memory_utilization=a.gpu_util)
load_s = time.time() - t0
tok = llm.get_tokenizer()
LIMIT = G["max_model_len"] - 3000   # room left for the corrected program


def chat(msgs):
    return tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=G["enable_thinking"])


def feedback(err):
    err = " ".join(str(err).split()).split(" at ")[0][:400]
    return ("That program does not work. Rendering it failed with:\n" + err + "\n\nWrite the complete corrected program. Keep to the rules for the "
            "drawing tools given above.")


total = gen_s = 0
for k0 in range(0, len(todo), a.chunk):
    part = todo[k0:k0 + a.chunk]
    st = {c["case_id"]: dict(i=c["case_id"], prompt=c["prompt"], seed=c["seed"], kind=kind_of(c["prompt"]), attempts=[], route="failed", tokens=0) for c in part}
    live = {c["case_id"]: c for c in part}
    by = dict(live)
    last = {}   # id -> (raw completion, error) of the tools attempt
    for route in ROUTES:
        jobs = []
        for i, c in live.items():
            if route in ("tools", "repair") and st[i]["kind"] == "plain":
                continue
            system = {"role": "system", "content": sp + "\n\n" + DOCS[st[i]["kind"]]} if st[i]["kind"] != "plain" else None
            if route == "tools":
                jobs.append((i, chat([system, {"role": "user", "content": c["prompt"]}]), c["seed"]))
            elif route == "repair":
                if i not in last:
                    continue
                text = chat([system, {"role": "user", "content": c["prompt"]}, {"role": "assistant", "content": last[i][0]}, {"role": "user", "content": feedback(last[i][1])}])
                if len(tok(text).input_ids) <= LIMIT:
                    jobs.append((i, text, c["seed"]))
            else:
                jobs.append((i, chat([{"role": "system", "content": sp}, {"role": "user", "content": c["prompt"]}]), c["seed"] + (route == "base2")))
        if not jobs:
            continue
        t1 = time.time()
        res = llm.generate([j[1] for j in jobs], [SamplingParams(temperature=G["temperature"], top_p=G["top_p"], top_k=G["top_k"], max_tokens=G["max_tokens"], seed=j[2]) for j in jobs])
        gen_s += time.time() - t1
        codes = {j[0]: strip_fence(r.outputs[0].text) for j, r in zip(jobs, res)}
        withlib = route in ("tools", "repair")
        got = render([(i, with_library(by[i]["prompt"], code) if withlib else code) for i, code in codes.items()], f"c{k0}_{route}")
        for j, r in zip(jobs, res):
            i, o = j[0], r.outputs[0]
            ok, err, png = got[i]
            if ok and o.finish_reason != "stop":
                ok, err = False, "the program was cut off at the token limit"
            if ok and withlib and st[i]["kind"] == "scene" and "drawScene(" not in codes[i]:
                ok, err = False, "the description names only library objects, but the program has no drawScene call: draw all the objects with ONE drawScene call"
            n = len(o.token_ids)
            total += n
            st[i]["tokens"] += n
            st[i]["attempts"].append(dict(route=route, tokens=n, ok=ok, error="" if ok else " ".join(str(err).split())[:300]))
            if ok:
                st[i]["route"] = route
                st[i]["uses_library"] = withlib
                (out / f"{i}.js").write_text(codes[i])
                shutil.copy(png, out / f"{i}.png")
                del live[i]
            elif route == "tools":
                last[i] = (o.text, err)
        print(f"  {route}: {len(jobs)} attempts, {sum(st[j[0]]['route'] == route for j in jobs)} pass", flush=True)
    with open(out / "gen.jsonl", "a") as f:
        for c in part:
            f.write(json.dumps(st[c["case_id"]]) + "\n")
    print(f"{min(k0 + a.chunk, len(todo))}/{len(todo)} prompts, {total} tokens, {total / max(gen_s, 1e-9):.1f} tok/s", flush=True)
print(f"model loaded in {load_s:.0f} s, generation {gen_s:.0f} s; images in {out}", flush=True)

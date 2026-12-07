#!/usr/bin/env python3
"""Generate the fetch-free companions of the engine (for the thin-loader Home):
engine/shell.js (page markup), engine/version.js, engine/engine.css.js (CSS fallback), engine/seed/demo.js.
Usage: python3 tools/build-loader.py <engine-version>"""
import json, os, re, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = lambda *p: os.path.join(root, "engine", *p)
ver = sys.argv[1]
html = open(os.path.join(root, "index.html"), encoding="utf8").read()
body = html.split("<body>", 1)[1].rsplit("</body>", 1)[0]
body = re.sub(r"<script[^>]*>.*?</script>", "", body, flags=re.S).strip()
w = lambda path, s: open(path, "w", encoding="utf8").write(s)
w(E("shell.js"), "window.SPACES_SHELL=" + json.dumps(body, ensure_ascii=False) + ";\n")
w(E("version.js"), "window.SPACES_ENGINE_VER=" + json.dumps(ver) + ";\n")
w(E("engine.css.js"), "window.SPACES_CSS=" + json.dumps(open(E("engine.css"), encoding="utf8").read(), ensure_ascii=False) + ";\n")
demo = json.load(open(E("seed", "demo.json"), encoding="utf8"))
w(E("seed", "demo.js"), "(window.SPACES_SEEDS=window.SPACES_SEEDS||{}).demo=" + json.dumps(demo, ensure_ascii=False, separators=(",", ":")) + ";\n")
pj=os.path.join(root,"package.json")
d=json.load(open(pj)); d["version"]=ver
w(pj, json.dumps(d,indent=2,ensure_ascii=False)+"\n")
print("ok", ver)

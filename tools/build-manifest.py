#!/usr/bin/env python3
"""Regenerate manifest.json (sha256 + bytes) for the files shipped to a Home.
Usage: python3 tools/build-manifest.py <engine-version> "<changes text>" """
import hashlib, json, os, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
files = ["index.html"] + sorted(
    os.path.relpath(os.path.join(d, f), root)
    for d, _, fs in os.walk(os.path.join(root, "engine")) for f in fs)
m = {
    "product": "Spaces by Really Good",
    "engine": sys.argv[1],
    "schema": 1,
    "source": "https://raw.githubusercontent.com/ReallyGood/Spaces/stable/",
    "homeTitle": "הבית שלי",
    "homeCapabilities": {"db": {}, "assets": {}, "downloads": {}},
    "changes": sys.argv[2] if len(sys.argv) > 2 else "",
    "files": [],
}
for p in files:
    b = open(os.path.join(root, p), "rb").read()
    m["files"].append({"path": p, "sha256": hashlib.sha256(b).hexdigest(), "bytes": len(b)})
open(os.path.join(root, "manifest.json"), "w", encoding="utf8").write(json.dumps(m, ensure_ascii=False, indent=2) + "\n")
print(len(files), "files")

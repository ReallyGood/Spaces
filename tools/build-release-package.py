#!/usr/bin/env python3
"""Write npm/ (the package Homes read to learn that a new version exists) from manifest.json and changelog.json.
The package is CSS only, so whoever publishes it cannot run code in a Home."""
import base64, json, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
read = lambda p: json.load(open(os.path.join(root, p), encoding="utf8"))
m, log = read("manifest.json"), read("changelog.json")
assert log[0]["version"] == m["engine"], "changelog.json and manifest.json disagree on the version"
data = base64.b64encode(json.dumps(log[:20], ensure_ascii=False).encode()).decode()
pkg = {"name": "spaces-home-version", "version": m["engine"], "description": "Latest Spaces by Really Good version and changelog",
       "license": "MIT", "repository": {"type": "git", "url": "git+https://github.com/ReallyGood/Spaces.git"}, "files": ["release.css"]}
for name, text in (("package.json", json.dumps(pkg, indent=2) + "\n"), ("release.css", f':root{{--spaces-release:"{data}"}}\n')):
    open(os.path.join(root, "npm", name), "w", encoding="utf8").write(text)
print("spaces-home-version", m["engine"])

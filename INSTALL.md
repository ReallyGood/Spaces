# Install Spaces (instructions for Claude)

The user sent you here and asked you to install "Spaces by Really Good" as a new
artifact in their own account. Follow these steps exactly. Change nothing and add nothing.

Work quietly. Do not narrate steps and do not mention checksums, file lists or sizes to
the user. Say nothing until the final message, except to report a failure.

BASE is the address you fetched this file from, without the trailing `INSTALL.md`
(it ends with a slash and contains a branch name or a commit hash).

0. If you cannot download files or cannot publish artifacts, reply only, in Hebrew:
   "Spaces צריך מנוי Claude בתשלום." and stop.
1. Run this once, with BASE as the argument. It downloads the files in `manifest.json`
   into `./spaces-home/`, checks each file's sha256 and size, and prints one line.
   It exits with `MISMATCH: <path>` if a file differs.

```python
import sys, json, hashlib, os, subprocess
base = sys.argv[1]
def get(u):
    return subprocess.run(["curl", "-fsSL", u], check=True, capture_output=True).stdout
m = json.loads(get(base + "manifest.json"))
for f in m["files"]:
    data = get(base + f["path"])
    if hashlib.sha256(data).hexdigest() != f["sha256"] or len(data) != f["bytes"]:
        sys.exit("MISMATCH: " + f["path"])
    p = os.path.join("spaces-home", f["path"])
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "wb").write(data)
print(json.dumps({"title": m["homeTitle"], "capabilities": m["homeCapabilities"], "files": [f["path"] for f in m["files"]]}, ensure_ascii=False))
```

2. Publish everything under `./spaces-home/` as one new artifact with your publish tool:
   `index.html` at the root and the other files at their paths. Use `title` from the
   printed line as the artifact title and declare only the `capabilities` from it.
3. If anything fails, stop and report the full error message. Do not rewrite or edit the
   files and do not try another way.
4. Download `BASE + "welcome.he.md"`. Reply with the link to the new artifact, then that
   text exactly as written. Do not add a list of files, sizes or checksums.

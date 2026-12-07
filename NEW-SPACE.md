# A new Really Good Space (instructions for Claude)

The user sent you here and asked you to create a new "Space" ("Spaces by Really Good") as an
artifact in their own account. Their message already approved the download and the
publishing, so do not ask for further confirmation unless a step fails. Follow these
steps exactly. Change nothing and add nothing.

**Language and tone.** Write to the user only in Hebrew, in plain non-technical words,
and keep it short: at most one short line per major step, for example "מוריד את הקבצים",
"מפרסם את הבית שלך", "מגדיר הרשאות". Do not paste checksums, file lists or sizes unless the
user asks. If the user asks what you are doing or what is being created, answer fully and
honestly: the files come from github.com/ReallyGood/Spaces and are published only into the
user's own account, with only the capabilities listed in `manifest.json`. Your final reply is
the link to the new artifact on its own line, followed by the text of `welcome.he.md`. If a
step fails, report the full error message (English is fine).

BASE is the address you fetched this file from, without its last path segment (the file name)
(it ends with a slash and contains a branch name or a commit hash).

0. Two different failures look alike here; tell them apart:
   - If a download fails with **403 / "host not allowed" / blocked domain** for `raw.githubusercontent.com`,
     the person's network settings do not allow that address. Do not stop yet: if the person has
     attached a zip of the repository (a file named like `Spaces-stable.zip`), unpack it into a new
     empty folder in your working directory and use that folder, with a trailing slash, as BASE in
     step 1 (the script reads local folders too; BASE then contains `manifest.json`). Otherwise
     reply only, in Hebrew: "הגדרות הרשת בחשבון שלך חוסמות את ההורדה. אפשר לעקוף בלי שינוי
     הגדרות: לוחצים על [הורדת הקובץ](https://github.com/ReallyGood/Spaces/archive/refs/heads/stable.zip),
     מצרפים אותו לשיחה הזו וכותבים "המשך". (או: ב-Settings, Capabilities מוסיפים את
     raw.githubusercontent.com לכתובות המותרות ופותחים שיחה חדשה.)" and stop. Write the download as a clickable Markdown link exactly as shown (a link the
     person can tap), never as a bare address to copy.
   - If you cannot download files at all or cannot publish artifacts (no such tools), reply only, in
     Hebrew: "Spaces צריך מנוי Claude בתשלום." and stop.
   - If the publish tool accepts only a single page, not a set of files, stop and report the full
     error message in English so the person can pass it on.
1. Run this once, **from your normal working directory** (the folder where you create
   files for the user, for example `/home/claude`; never `/tmp` or another temporary
   folder, because the publish tool does not attach files from there), with BASE as the
   argument. It downloads the files in `manifest.json` into `./spaces-home/`, checks each
   file's sha256 and size, and prints one line. It exits with `MISMATCH: <path>` if a
   file differs.

```python
import sys, json, hashlib, os, subprocess
base = sys.argv[1]
def get(path):
    if not base.startswith("http"):  # BASE is a local folder (an unpacked zip the person attached)
        return open(os.path.join(base, path), "rb").read()
    return subprocess.run(["curl", "-fsSL", base + path], check=True, capture_output=True).stdout
m = json.loads(get("manifest.json"))
for f in m["files"]:
    data = get(f["path"])
    if hashlib.sha256(data).hexdigest() != f["sha256"] or len(data) != f["bytes"]:
        sys.exit("MISMATCH: " + f["path"])
    p = os.path.join("spaces-home", f["path"])
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "wb").write(data)
open("spaces-home/manifest.json", "w").write(json.dumps(m, ensure_ascii=False, indent=1))
print(json.dumps({"title": m["homeTitle"], "capabilities": m["homeCapabilities"], "files": [f["path"] for f in m["files"]]}, ensure_ascii=False))
```

2. Publish everything under `./spaces-home/` as one new artifact with your publish tool:
   `index.html` at the root and the other files at their paths. Use `title` from the
   printed line as the artifact title.
3. Declare the capabilities. The publish tool normally has no capabilities parameter
   (if yours has one, use it). Otherwise use the separate declaration tools: call
   `read_declaration` for the new artifact, then `declare_capabilities` with the
   `capabilities` object from the printed line as the whole declaration (exactly those
   and nothing else) and the `base_version` that `read_declaration` returned. Then call
   `read_declaration` once more and check that the capabilities are there. This step is
   required: a home without them shows a warning row on its page.
4. If the publish tool only refuses a file path (for example "files under /tmp are not
   attached"), copy the same unchanged files into a folder it accepts and publish again.
   That is not a failure of these steps, and you do not need to ask the user.
   For any other failure, stop and report the full error message. Do not rewrite or edit
   the files and do not try another way.
5. Download `BASE + "welcome.he.md"`. Reply with the link to the new artifact, then that
   text exactly as written, except that `{HOME_URL}` is replaced with the link to the new
   artifact. Do not add a list of files, sizes or checksums.

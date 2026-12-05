# Install Spaces (instructions for Claude)

The user sent you here and asked you to install "Spaces by Really Good" as a new
artifact in their own account. Follow these steps exactly. Change nothing and add nothing.

BASE is the address you fetched this file from, without the trailing `INSTALL.md`
(it ends with a slash and contains a branch name or a commit hash).

0. If you cannot download files or cannot publish artifacts, reply only, in Hebrew:
   "Spaces צריך מנוי Claude בתשלום." and stop.
1. Download `BASE + "manifest.json"` (for example with `curl -fsSL`) and read it.
2. For every entry in its `files` list, download `BASE + <path>` into a new folder,
   keeping the same relative path. Check each file's sha256 and byte size against the
   manifest. If one differs, stop and report which file.
3. Publish all of those files as one new artifact with your publish tool: `index.html`
   at the root and the other files at their listed paths. Use `homeTitle` from the
   manifest as the title and declare only the capabilities in `homeCapabilities`.
4. If anything fails, stop and report the full error message. Do not rewrite or edit the
   files and do not try another way.
5. When it succeeds, open the artifact and list the published files with their sizes.
   Then tell the user in Hebrew, in two short sentences, that the home is ready.

# Guide: update the Home's engine files

The engine files of this Home (everything under `engine/`, plus `index.html`) come from Ronny's repository. They change only when the owner asks. Your data is never touched by an update.

1. **Check.** `manifest.json` in the Home records the installed version and its source (`source` = the base address of the released files; if it is missing, the default is `https://raw.githubusercontent.com/ReallyGood/Spaces/stable/`). Download the latest `manifest.json` from that source (`curl -fsSL <source>/manifest.json`) and compare the `engine` versions. If the Home has no `manifest.json`, say the Home predates updates and offer to reinstall the files from the link Ronny sent.
2. **Tell them what is new**, from the manifest's `changes` text, in plain Hebrew, a few lines. Ask: update now, or later?
3. **Compare files** by `sha256`: for each file in the new manifest, compare the Home's current file with the **installed** manifest's hash:
   - unchanged locally → replace with the new file
   - new → add; removed (`removed[]`) → delete
   - **changed locally** (the Home's file differs from the installed hash) → conflict. Explain in plain words what is different and what is new, and offer: keep mine, take the new one, or try to merge (take the original from the source at the installed `commit`, then do a three-way merge). Never overwrite local changes without asking.
   - **`index.html` is special.** The artifact service rewrites its `<title>` line to the Home's name, and its `window.SPACES_CONFIG = …` line holds this Home's own settings. So a hash difference on `index.html` alone does not mean a local change: compare it with those two lines taken out, against the original at the installed `commit` when the manifest has one; without a `commit`, treat it as unchanged. When you write the new `index.html`, put the Home's own `<title>` and `SPACES_CONFIG` lines back in place of the new file's.
   - **Never touch** files outside the manifest (the Home's own `home/` folder: `home/mods.json`, `home/mods/*`) or any `mod_*` collection in the database. Publish with the default patch mode, never `mode: "replace"`, so those files stay.
4. **Publish** the result as a new version of the same artifact (keep its address); the old version stays in its history, so it can be undone. Update `manifest.json` in the Home to the new one.
5. Say what changed in one or two lines, and that nothing in their data changed.
6. If something fails, report the exact error to the person and stop. Do not leave the Home half-updated: either all files or none.

## How to talk about it
The person wants to design their home, not to review a release. Speak plainly and warmly, in Hebrew, as if telling a friend what is new.
- Offer: one or two lines about what they will notice ("אפשר עכשיו למחוק ולערוך חללים מהרשימה"), then "לעדכן עכשיו או אחר כך?". No version numbers beyond "גרסה חדשה", no file names, no hashes.
- While working: at most one short line ("מעדכן את הבית…"). Do the checks (hashes, sizes, comparing files) silently; they are for you, not for the report.
- When done: two lines at most: that the update is in and what is new for them, and that their rooms, furniture and plans were not touched. Mention a problem only if there is one, in plain words, with what you suggest.
- Keep the technical detail ready: if they ask what exactly changed, answer fully and honestly (files, versions, checks). Plain is not the same as hiding.


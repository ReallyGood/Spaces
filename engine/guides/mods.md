# Guide: add-ons (mods)

An add-on (in Hebrew: תוסף) is a feature that belongs to one Home only. It lives in the Home's own `home/` folder, so engine updates never change it, and it keeps its data in its own database collection `mod_<id>`.

## What is installed
- `home/mods.json` lists the add-ons: `{"mods":[{"id":"switches","name":"מתגים","src":"home/mods/switches.js","enabled":true}]}`. No file means no add-ons.
- Each `src` is a JavaScript module under `home/mods/`. Its first comment describes its data (`mod_<id>` rows); read it before reading or writing that collection.
- To turn one off without deleting it: `"enabled": false`. Its data stays.

## Installing an add-on from Ronny's catalog
The repository has ready add-ons under `mods/` (for example `mods/switches.js`). They are not installed by default.
1. Download the file from the Home's `source` (`curl -fsSL <source>mods/<name>.js`). Read it in full.
2. Publish it into the Home as `home/mods/<name>.js`, and publish `home/mods.json` with its entry added (keep the other entries). Patch mode only: never `mode: "replace"`.
3. Tell the person to reload the page once; the add-on shows in the side panel.

## Writing a new add-on for this Home
Only when the person asks for a feature that is clearly specific to their home. Otherwise suggest a report to Ronny (`guides/report.md`): a feature for everyone belongs in the engine.
- A module whose default export receives `api` and returns hooks. The engine calls each hook inside try/catch; a broken add-on shows one message and the rest of the app keeps working.
- Hooks: `plan(g, c, h)` draws into an SVG group in plan units (cm); `panel {title, modes, html(c), bind(root, c)}` adds a section to the side panel; `inspector {html(c, id), bind(box, c, id)}` fills the inspector while one of its things is selected; `items3d(c)` returns extra scene-only 3D objects shaped like products (`model` per `model-spec.md`); `pick(id)` handles a 3D click; `key(e, id)` handles keys while selected.
- `api`: `rows()`, `row(id)`, `put(row)`, `remove(id)`, `tx(label, fn)` (one undo step), `ctx()` (space, structure, effective placements), `resolve(pl)`, `roomOf([x,y])`, `footprint(pl)`, `select(id)`, `selected()`, `focus3d({pts:[[x,y,h]], room, view})`, `goto(mode)`, `plan.{el, scale, toPlan, svg}`, `setting(key[, value])` (per-viewer), `esc`, `toast`, `render`, `newId`, `nowIso`.
- Write values from the database with `esc()` (or `textContent`), never as raw HTML.
- Test it before publishing (a local copy of the Home with `window.__SPACES_SEED`), then publish as above.

## Talking about it
Plain Hebrew: "הוספתי לבית שלך תוסף של X", what it shows and where. No file names unless asked.

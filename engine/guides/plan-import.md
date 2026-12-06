# Guide: plan import, scale and fixing the structure

Goal: from a plan the person has (a scan, a PDF page, a photo of a drawing, a screenshot) build the structure of their home (walls, openings, rooms) at the right scale, and show the plan itself behind the drawing so they can check it. Read `schema.md` first.

## 0. What you need
- The plan image. View it before anything else. If it is a PDF, render the page to an image.
- **One known length** to fix the scale. Best first: a dimension written on the plan (a dimension line or a room size). Next: a piece of furniture whose size they know ("the bed is 160×200", "the sofa is 2.2 m"). Last resort: a standard door leaf (about 80–90 cm); say it is an estimate and ask for a real measurement later. Ask the person for it if none is visible. Prefer a long length (a whole wall) over a short one: the error shrinks.
- Which part: the whole home, or one room? Start with the part they care about.

## 1. Put the plan behind the drawing
1. Decide which space this plan is for: the open one if it is empty, an existing empty space the person created, or a **new space row** when the Home already holds other spaces (never overwrite another space's structure). Make sure there is a space, a structure and the current scenario. In an empty Home create them (`seed/demo.json` shows the row shapes): bounds big enough for the plan, `geometry` with empty `walls`, `openings`, `rooms`, `outdoor`, `annotations: {dimensions: []}`.
2. Store the image. Prefer `upload_asset` → `structures.underlay.asset`. If uploading is not possible, downscale to at most 1600 px on the long side, save as JPEG (quality 70, a few passes lower if needed) and keep the base64 under about 180 KB, then use `underlay.url = "data:image/jpeg;base64,…"` (a database document is limited to 256 KB).
3. Set `underlay = {asset|url, x, y, w, h, rot: 0, opacity: 0.5}`. Choose `x`,`y` so the plan starts near the origin and `w` from your best guess at the scale; `h = w × (image height / image width)`. Keep the aspect ratio exact.

## 2. Calibrate the scale
Two ways; use the first when you can measure pixels, otherwise the second.
- **You compute it.** Read two pixel positions on the image that bound the known length (`P1`, `P2`; estimate carefully from the image, using dimension lines and corners). Then `cm_per_px = known_cm / distance_px(P1, P2)`, `w = image_width_px × cm_per_px`, `h = image_height_px × cm_per_px`, and set `x`,`y` so that the plan's top-left is where you want it. Say it is accurate to about ±2–3 %.
- **The person does it in the app.** In plan mode the side panel has "תכנית מקור" with **כיול סקייל**: click both ends of a known length in the image, type the real length, the image scales. **הזזה וסיבוב** drags and rotates it by half-degree steps. Explain it in two sentences and let them do it; it is faster than guessing.

**Verify with a second length** (another room dimension on the plan, a window, a door). If it is off by more than 3 %, recalibrate with the longer one. Tell the person which lengths you checked.

## 3. Trace the structure
Work in plan cm: `x_cm = underlay.x + px × (underlay.w / image_width_px)`, and the same for y.
- Outer walls first, then interior walls, then openings, then rooms.
- **Walls** are axis-aligned rectangles `[x, y, w, h]` (see `schema.md`). Use the thickness drawn on the plan (typical: exterior 20–25, interior 10–12). Snap coordinates to whole cm; neighbouring walls should meet or overlap by the thickness so corners are closed. Give readable ids (`north`, `west`, `bedroomE`).
- **Rooms** are polygons of the **inner floor area**, clockwise or counter-clockwise, without the walls. Name them in Hebrew as on the plan. `labelAt` = a point near the centre. Add `ceilingHeight` only if known (default is fine).
- **Openings**: windows and doors sit on a wall, with `from`/`to` in absolute coordinates along it. Door leaves: copy the shape of an existing door in the Home (or `seed/demo.json`) and check the swing on the page.
- Diagonal walls: not supported. Approximate with a few steps and say so.
- Balconies and terraces go in `outdoor` as polygons.
- A few dimension labels in `annotations.dimensions` are nice but optional.

Write everything in one batch to the structure row. Then run the check below.

## 4. Check before you show it
Run a quick script over the geometry you wrote (Python is fine) and fix anything it reports:
```python
def check(g):
    errs = []
    W = {w["id"]: w for w in g["walls"]}
    for w in g["walls"]:
        x, y, ww, hh = w["rect"]
        if min(ww, hh) < 5 or min(ww, hh) > 60: errs.append(f'wall {w["id"]}: thickness {min(ww,hh)}')
    for o in g["openings"]:
        w = W.get(o["wallId"])
        if not w: errs.append(f'opening {o["id"]}: unknown wall {o["wallId"]}'); continue
        x, y, ww, hh = w["rect"]; lo, hi = (x, x + ww) if ww >= hh else (y, y + hh)
        if not (lo <= o["from"] < o["to"] <= hi): errs.append(f'opening {o["id"]}: {o["from"]}–{o["to"]} outside the wall {lo}–{hi}')
    for r in g["rooms"]:
        p = r["polygon"]
        if len(p) < 3: errs.append(f'room {r["id"]}: fewer than 3 points')
        a = abs(sum(p[i][0]*p[(i+1)%len(p)][1] - p[(i+1)%len(p)][0]*p[i][1] for i in range(len(p)))) / 2 / 10000
        if a < 1.5 or a > 200: errs.append(f'room {r["id"]}: area {a:.1f} m² looks wrong')
    return errs
```
Room areas are a good scale sanity check: compare with any area written on the plan.

## 5. Show it and iterate
Tell the person (Hebrew, short) to look at the open page: the plan image is behind the drawing at 50 % opacity (the "תכנית מקור" panel has the slider). Ask them to check three things: the outer walls sit on the image, the doors and windows are in the right places, the room names are right. Do not claim it is exact.

## Fixing the structure
Requests like "this wall should be 12 cm to the left", "the window is wider", "this wall is not there" are small data edits; do them directly and tell the person what moved.
| Request | What to change |
|---|---|
| Move a wall | its `rect` x or y. Also move the adjacent **room polygon edge** by the same amount and every opening on that wall (`from`/`to` along the axis you moved on, if the wall moved along its own length) |
| Change thickness | `rect` w or h. Keep the inner face where it is: the room polygon does not change; shift the wall's outer edge |
| Remove a wall | delete it from `walls`, delete its openings, and merge the two room polygons into one if the rooms become one |
| Resize or move a window/door | `from`/`to`. Windows: `sill`, `head` |
| Add a door or window | a new opening on the wall, ids like `o-<room>`, `w-<room>` |
| Change a room outline or name | the room polygon / `name` |
| Add a wall | a new rect, then update the room polygons it divides |
After any structure edit run the check in section 4 again. Furniture that was placed against a moved wall will not follow it; tell the person and offer to move those items (`guides/home-editor.md`).

## When the plan is poor
Low-resolution photos, perspective distortion or hand drawings: say so, draw the main walls only, and offer to refine room by room with measurements the person takes with a tape. Two or three real measurements (room width, room length, door width) per room give a better structure than a perfect-looking trace.

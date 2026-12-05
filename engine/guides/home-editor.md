# Guide: furniture and built-ins (add, move, remove, change)

Read `schema.md` first. You write rows straight to the Home database; the open page updates live.

## Add something
1. Find the room (list `structures` → `geometry.rooms`) and the current scenario (`scenarios` with `kind: current`). If no room is named and none is obvious, create the product and item only: they appear in the page's "פריטים חדשים ולא משובצים" and in the store ("מחסן"), and the person places them from the inspector ("שיבוץ בבית").
2. **Product**: reuse an existing product when it is the same thing (a second dining chair = one more item of the same product). Otherwise start from `seed/catalog.json` (generic starter pieces with realistic sizes) or from the person's numbers (always prefer measured sizes). Copy the row with a fresh id `pr-<thing>`, `kind: "custom"`. Say when a size is a typical value and ask for the real one if it matters.
3. **Item**: `{id: it-<thing>[-n], productId, label: null, homeSpaceId: <space id>, notes: null}`.
4. **Placement**: `{id: pl-<thing>[-n], scenarioId, itemId, layer, x, y, rotation, mirror: false, overrides: {}}`. Layer: `builtin` for things fixed to the wall or floor (kitchen counters, wardrobes built in, fridge niche, sanitary ware), `furniture` for movable things, `decor` for cushions, plants, rugs, lamps, pictures, curtains.

## Where to put it (do this in order)
1. Read the room polygon, the walls and openings around it, and the placements already in that room (fetch their items and products for footprints). Attached placements (`parentId`) store coordinates local to their host.
2. Use the person's words and photos: what it stands next to or faces (the bed's head on the east wall, the sofa facing the TV).
3. Otherwise the typical spot: wardrobes and shelves flush against a wall, a bed with its head on a wall and walkable space on both sides, a TV facing the bed or sofa, a nightstand next to the bed head.
4. Compute: the footprint is centred on `x, y`; the back is local −y. **Against a wall:** `rotation` 0 → back to the north wall, 90 → east, 180 → south, 270 → west; set the centre so the back edge touches the wall's inner face (`depth/2` from the face).
5. Check: inside the room polygon, no overlap with other footprints, not inside a door's swing, not blocking a window with something tall, at least 60 cm walkway in front of wardrobes and beds.
6. Tell the person in one line where you put it ("על הקיר הדרומי, פונה למיטה") so they can move it if you guessed wrong.

## Things on other things and wall-hung things
- Resting on furniture (a lamp on a nightstand, a vase on a table): `parentId` = the host's placement id; `x`, `y`, `rotation` are **local to the host** (offset from its centre in its axes, local +y = its front). `elev` stays absolute from the floor. World position = host centre + the local offset rotated by the host's rotation.
- Hung on a wall (TV, shelf, wall cabinet, mirror): do not attach; set the placement `elev` (cm from the floor to the object's base) and put it against the wall as above. `height` stays the object's own height; `elev` lifts its base.
- Small objects (lamp, plant, vessel sink) stack automatically on furniture under their centre when `elev` is empty.

## Move, rotate, remove
- Move or rotate: change `x`, `y`, `rotation` of the placement. Items attached to it follow automatically.
- "Remove it": delete the placement only (the item stays in the store, so it can come back). Delete the item and product only if they say it is gone for good and nothing else uses the product.
- Change a size or colour: edit the **product** (it changes every instance); if only one of several identical items changes, tell the person it will change all of them and ask.

## Several scenarios
The Home normally has one scenario, "מצב נוכחי" (what exists now). When the person wants to try a different arrangement, create a **branch**: a scenario with `parentId` = the current one and `kind: "proposal"`. A branch stores only the differences: a changed placement is an override row (`scenarioId` = branch, `of` = the original placement id, `base` = the original's `updatedAt`, plus the full placement fields), a removal is a row with `of`, `base` and `deleted: true`, a new object is a plain row. Write to the current scenario unless they name a branch.

## Finishing
Layers can be hidden or locked in the page; do not touch them. If the person asks to see something, steer the open page: write the `views` doc `__go` = `{id: "__go", at: <now, ISO>, mode: "plan"|"design"|"3d", view: "walk"|"overview", room: <room id>|null, item: <placement id>|null}`.

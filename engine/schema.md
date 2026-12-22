# Spaces – data shapes (cm)

All rows: `id`, `schemaVersion: 1`, `createdAt`, `updatedAt`.

| Table | Fields that matter |
|---|---|
| `spaces` | `name`, `subtitle`, `type` (home/office), `activeStructureId`, `sortOrder` |
| `structures` | `spaceId`, `name`, `sky?` (`{sunAz, sunAlt, moonAz, moonAlt}` degrees, azimuth 0 = plan north, 90 = east; where the sun and moon stand in 3D; ask which way the main windows face and set the sun so it shines through them), `units: "cm"`, `bounds {x,y,w,h}` (the drawing area), `northAngle`, `geometry`, `sources[]` (short notes shown in the plan panel), `underlay?` |
| `scenarios` | `spaceId`, `structureId`, `parentId` (null = current state), `kind` (current/proposal), `name`, `finishes {roomId: {floor, wall}}`, `wallFinishes {"wallId:side:roomId[:zone]": finish}` |
| `products` | the shared design: `name`, `category`, `kind` (catalog/custom), `defaultLayer`, `footprint {shape: rect/ellipse/pebble, w, d}`, `height`, `seatHeight?`, `elev?`, `symbol`, `color`, `model?`, `light?`, `notes` |
| `items` | one physical object: `productId`, `label?`, `homeSpaceId`, `notes` |
| `placements` | where an item stands in a scenario: `scenarioId`, `itemId`, `layer` (builtin/furniture/decor), `x`, `y` (centre), `rotation` (clockwise degrees), `elev?`, `mirror`, `overrides {}`, `parentId?` (host placement; then x/y/rotation are local to the host) |

Two identical objects = one product + two items + two placements. A product edit changes all instances.

## `structures.geometry`
```json
{ "walls":    [ {"id":"north","kind":"exterior","rect":[x,y,w,h]} ],
  "openings": [ {"id":"w-living","kind":"window","wallId":"north","from":100,"to":300, "sill":90,"head":210},
                {"id":"o-door","kind":"door","label":"דלת","wallId":"part","from":150,"to":230,
                 "leaves":[{"hinge":[480,230],"length":80,"swing":[-1,0],"toward":[0,-1]}]} ],
  "rooms":    [ {"id":"living","name":"סלון","type":"living","labelAt":[240,200],"polygon":[[0,0],[480,0],[480,400],[0,400]],"ceilingHeight":260} ],
  "outdoor":  [ {"id":"balcony","name":"מרפסת","type":"balcony","labelAt":[x,y],"polygon":[[x,y],…]} ],
  "annotations": {"dimensions":[{"from":[0,-30],"to":[480,-30],"label":"480","offset":[0,-20]}]} }
```
- **Walls** are axis-aligned rectangles `rect: [x, y, w, h]` (top-left corner and size, cm). The short side is the thickness. `kind`: exterior, interior, safe-room. Diagonal walls are not supported; approximate them with steps.
- **Rooms** are polygons of the *inner* floor area (they do not include the walls). A room is independent of the walls: when a wall moves, fix the room polygon too.
- **Openings** sit on a wall (`wallId`). `from`/`to` are **absolute plan coordinates along the wall's long axis** (x for a horizontal wall, y for a vertical one), not offsets. `kind`: door, sliding-door, window, slider (glass door), passage. Windows may carry `sill` and `head` (cm from the floor). A door's `leaves[]` give the drawn swing: `hinge [x,y]`, `length`, `swing [dx,dy]` (direction the leaf points when open), `toward [dx,dy]` (side it opens to). Copy the pattern of an existing door and look at the page to check it.
- **Underlay** (the scanned plan behind the drawing): `{ "asset": "<asset id>" | "url": "<https or data: URL>", "x", "y", "w", "h" (cm, top-left and size before rotation), "rot" (degrees about the centre), "opacity" (0–1) }`. The app has a "כיול סקייל" tool that scales it from one known length.

## Symbols (simple 3D and 2D look when a product has no `model`)
rect, closet, counter, table, chair, sofa, bed, toilet, wallToilet, sink, vessel, bathtub, shower, bench, washer, fridge, cooktop, tv, grill, light, plant.

## Layers
`builtin` (kitchen, wardrobes, sanitary, anything fixed to the wall or floor), `furniture` (movable), `decor` (cushions, plants, rugs, curtains, lamps, pictures). Placement `layer` decides which toggle shows it.

## Conventions
- A product's **back** (against the wall: sofa back, bed headboard, wardrobe back) is at local −y. `rotation` is clockwise: 0 → back to the north, 90 → east, 180 → south, 270 → west.
- `height` = top of the object from the floor. `elev` lifts the base (wall TV, wall cabinet, shelf). Small things on furniture (lamp on a nightstand) are lifted automatically from the host under their centre.
- Finishes: `scenario.finishes[roomId] = {floor: {tex, color?, rot?}, wall: {...}}`; texture ids are listed in `model-spec.md`.

## Add-on collections
Each installed add-on keeps its rows in `mod_<id>` (dashes become underscores). The engine does not read them; the add-on's own file (`home/mods/<id>.js`) describes its rows in its first comment. Exports include them; updates never touch them.

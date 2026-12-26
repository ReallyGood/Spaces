# Spaces – 3D object model spec (v1)

How a product gets a detailed 3D look. The page renders, in order: `product.mesh` (glTF file), then `product.model` (JSON part-tree), then the simple shape from `product.symbol`. The JSON part-tree is the default: any chat can write it, and it needs no files.

## Format
```json
{"v":1,"size":[w,d,h],"materials":{"name":{"color":"#rrggbb","roughness":0.7,"metalness":0,"opacity":1,"glow":"#rrggbb"} | {"tex":"<library id>","color":"#rrggbb"}},"parts":[ ... ]}
```
- Units cm. `size` = real width (x), depth (y), height (z). The page scales the model to the product's footprint and height.
- Axes: x across the width (0 = centre), y front (+) / back (−; the back is against the wall), z up from the floor.
- Roughness: lacquer 0.15–0.25, satin wood ~0.4, fabric 0.9; chrome `metalness` 0.9 / `roughness` 0.25.

## Primitives
| Part | Shape | Good for |
|---|---|---|
| `box:[cx,cy,z0,w,d,h]` + `r` corner radius + `taper:[sx,sy]` | box, rounded box, frustum | frames, panels, cushions, baskets |
| `cyl:[cx,cy,z0,rx,ry,h]` + `rt` (top radius fraction) | cylinder, cone, frustum | legs, poufs, shades, round tables |
| `sphere:[cx,cy,z0,rx,ry,rz]` | ellipsoid resting on z0 | knobs, bulbs, round pillows |
| `lathe:{at:[cx,cy,z0],profile:[[r,z],…],ribs?,ribDepth?}` | profile revolved round the vertical axis | vases, lamps, bowls, sinks, toilets |
| `ring:[cx,cy,z0,a,b,t]` | upright oval ring (half-height a, half-width b, wire radius t) | chain links, hooks, handles |
| `extrude:{at:[cx,cy,z0],plane:"xz"/"yz"/"xy",pts:[[u,v],…],depth,smooth?,bevel?}` | 2D outline extruded | side frames (xz), L-shaped worktops (xy), curved organic bodies |
| `tube:{pts:[[x,y,z],…],r}` | round bar along a polyline | tubular frames, rails, shower arms |
| `pillow:[cx,cy,z0,w,d,h]` | soft cushion puffed along its thinnest side | sofa and bed cushions |

`plane`: xz = side profile extruded along y; yz = profile extruded along x; xy = top outline extruded up. `smooth:true` runs a closed spline through the points (20–30 points on the outline); `bevel` (0.3–1.5 cm) rounds edges and is the biggest step from "cardboard" to "object".

Modifiers on any part: `m` (material), `rot:[rx,ry,rz]` degrees, `sym:true` (mirror at −x), `rep:[n,dx,dy,dz]` (n stepped copies: slats, shelves, drawers), `radial:n` (n copies around the vertical axis).

`pillow` options: `puff` (edge thickness fraction, 0.2 back cushions … 0.6 seat), `tufts:[[a,b],…]` (buttons in dimples, a/b in −1…1), `seams:true`, `bm` (button material), `tuftR`, `dimple`, `crease`.

A lathe profile that runs outward from r = 0 faces down and is invisible from above: for tufting puffs run the profile from the outer radius inward.

## Materials and textures
Colour materials, or `tex` from the finish library (tinted by `color`): oak-natural, oak-light, oak-smoked, walnut, oak-herringbone, oak-veneer (continuous veneer, no joints), elm-reclaimed, corduroy (fine-wale upholstery), fabric-weave (mélange upholstery), porcelain-60-light, porcelain-80-beige, porcelain-120-concrete, porcelain-60-graphite, ceramic-30-white, ceramic-40x25-white, wood-look-tile, marble-calacatta, marble-nero, marble-nero-gold, marble-grey, terrazzo, microcement, deck, grass, paint.
`opacity` < 1 gives glass or sheer fabric (drawn on both sides). A `tex` material may set `roughness`, and `rot: 90` for cross-grain. `glow` (+ `glowI`) makes lit glass and bulbs glow at night; give bulbs no `opacity`. `lift` (0–1) adds soft self-light for surfaces seen from below.

## Light fixtures
`product.light = {"on":true,"at":[x,y,z],"color":"#ffd9a8","intensity":8,"distance":9}`: `at` is in cm in the model's axes (usually the bulb centre), `intensity` in candela (6–12 pendant over a table, 15–25 main ceiling fixture), `distance` in metres. `at` may be a list for fixtures with several bulbs (2–4 points; each is a real light and costs frame rate); `spot: <degrees>` + `penumbra` makes it fall downward like a shaded lamp. Fixtures are on at night only; a room with at least one fixture is lit only by its fixtures, so place all of a room's fixtures together.
Hung fixtures: category `lighting`, symbol `light`, footprint = shade diameter, `height` = shade bottom to ceiling, placement `elev` = height of the shade bottom above the floor (elev + height = ceiling height).

## Variants
An object with several states (table closed/open, sofa-bed folded/open) keeps one product with `variants:[{id,name,footprint?,height?,model?,light?}]` and `defaultVariant`; each variant has its own full `model`. The placement picks with `variant`; the inspector shows a toggle.

## Clock hands
A part with `"clock":"hour"|"minute"|"second"` and `"pivot":[x,z]` points at 12 and turns to the viewer's local time.

## Mesh tier (optional)
`product.mesh = {"asset":"<asset id>","fit":"contain","rot":[0,0,0],"source":"…","license":"…"}`. Upload a **`.glb`** (`model/gltf-binary`), ≤ 50k triangles and ≤ 3 MB, +y up, front toward +z. Keep the JSON model as fallback. A `.gltf` with base64 `data:` buffers also loads (the engine turns it into a `.glb` in memory, since 0.2.4: the artifact frame blocks fetching `data:` URIs), but `.glb` is smaller and preferred. If a mesh cannot load, the page shows a message naming the product and draws the JSON model instead.

## Example: simple armchair (86×82×72)
```json
{"v":1,"size":[86,82,72],"materials":{"frame":{"color":"#ecedea","roughness":0.45},"fabric":{"color":"#4b4947","roughness":0.9},"cushion":{"color":"#c9c5bd","roughness":0.95}},"parts":[
 {"box":[40.5,38.5,0,5,5,62],"m":"frame","sym":true},
 {"box":[40.5,-38.5,0,5,5,62],"m":"frame","sym":true},
 {"box":[40.5,0,58,5.4,82,4],"m":"frame","sym":true},
 {"box":[0,-39,4,76,3,54],"m":"fabric"},
 {"box":[0,1,26,76,74,4],"m":"frame"},
 {"box":[0,3,30,75,70,13],"m":"cushion","r":3},
 {"box":[0,-27,40,74,15,33],"m":"cushion","r":4,"rot":[-10,0,0]}]}
```

## Checklist
1. Overall W×D×H (measure, or estimate and say so).
2. Structure first (frame/legs/carcass), then panels, then soft parts, then accents.
3. 3–7 materials named by role; 6–30 parts; prefer one shaped part over a stack of boxes.
4. Verify parts stay inside `size` and touch the floor (z0 = 0) where they should.

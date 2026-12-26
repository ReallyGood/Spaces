# Guide: a detailed 3D look for one object, from photos

The page draws every product as a simple shape from its `symbol`. A product can carry a detailed `model` (a JSON part-tree) so it looks like the real object. Read `model-spec.md` for the format; this guide is the procedure.

1. **Identify the product.** Find the existing product in `products` (or create it with `guides/home-editor.md`). Its `footprint` and `height` must be the real sizes: the model is scaled to them.
2. **Gather facts.** Ask for overall width × depth × height if they know it, otherwise estimate from the photos and the room (a door leaf is about 205 cm high, a seat about 45) and say it is an estimate. Look at every photo: front, side, details (legs, handles, seams, cushions).
3. **Plan the parts** in this order: structure (frame, legs, carcass) → panels → soft parts (cushions, pillows) → accents (handles, buttons). Prefer one shaped part (taper, lathe, smooth extrude, tube) over a stack of boxes. 6–30 parts. 3–7 materials named by role (`frame`, `wood`, `fabric`).
4. **Axes:** x across the width (0 = centre), y front (+) / back (−), z up from the floor. The back is the side against the wall. Keep every part inside `size` and standing on z = 0 where it touches the floor.
5. **Colours and finishes:** sample colours from the photos (use hex). Wood, fabric and stone can use library textures (`tex`, ids in `model-spec.md`) with a tint `color`.
6. **Write it** to `products.model` (update the product row, nothing else). Keep it small: the document limit is 256 KB; a model is usually 2–8 KB.
7. **Compare with the photos, always, before you report.** Do not wait for the person to say it looks wrong: people expect a model that is clearly the same object.
   - Look at the result yourself: render it (a local copy of the Home, or a browser on the live page steered with `views/__go`, see `guides/home-editor.md`), from the same angle as the photos where you can.
   - Put the render next to each photo and check, in this order: silhouette and proportions; the parts that make it recognisable (shape of the body, controls, handles, legs, spouts, logos as a plain shape); colours and finishes; how it sits in the room (height, wall, neighbours).
   - Write down each clear difference, fix it, and look again. Keep going while a round still makes it clearly closer to the photos; usually 2–4 rounds. A JSON model that cannot get close enough is a sign to add parts or use the mesh tier (`model-spec.md`), not to stop.
   - Fix proportions before details, and details before colours.
8. Light fixtures: add `product.light` (see `model-spec.md`); lamps shine at night only.

In the report, say what you compared and what still differs from the photos (and why: hidden sides, unknown depth, exact colours). Be honest about what is a guess.

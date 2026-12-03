# Website (Akanksha)

The scrolling website that presents Concrete Evidence; the live app is the demo.

## storyboard/
The design prototype, built as a Claude design canvas. `Scroll.dc.html` is the full scrolling page
(logo opening, film slot, philosophy, pillars, vision, the 3D column, impact globe, process, model, team, go to app).
The other `.dc.html` files are single-section boards. Images, the logo and the 3D script are loaded from the
canvas (`/_blob/...` links), so these files are the source for the real site, not pages that open on their own.

## column3d/
The 3D column for "Inside a column": a 300 x 300 mm column, 4 bars of 25 mm, 10 mm ties with 135-degree hooks.
Scroll to explode the middle, zoom in, centre a bar and look down on a tie; drag to turn it at any stage.

- `index.html`: open it through a local server (`python -m http.server` in this folder, then
  http://localhost:8000). It loads `col.glb` and the four concrete textures next to it.
- `src/`: the code. `core.js` is the 3D scene (Three.js), `main.js` the stand-alone page, `embed.js` the version
  used inside the storyboard. Rebuild with esbuild:
  `npx esbuild src/main.js --bundle --minify --format=iife --outfile=bundle.js`, then paste into `src/page.html`.
- `blender/`: `build.py` makes the column and the explosion in Blender (`pip install bpy scipy`),
  `export.py` writes the GLB, `render.py` renders still frames. Compress the GLB with
  `npx gltf-transform optimize column.glb col.glb --compress meshopt --simplify false --prune-attributes false --instance false --join false --flatten false`.

The textures are generated (no photo sources). Model numbers on the site come from `team/diego/RESULTS.md` (model v4).

# Gradient Studio

A lightweight, local tool for generating gradient and spray-paint backgrounds for video
editing and animated credit sequences (built with DaVinci Resolve in mind). Mesh, linear,
radial and solid gradients, procedural aerosol spray layers, film grain and paper texture,
exported at full resolution as a flattened image or as separate transparent layers.

![Gradient Studio screenshot](docs/screenshot.png)

- **Gradients**: linear, radial, multi-point mesh and solid. Up to 8 colors, mixed in OKLab
  (or OKLCH, linear RGB, sRGB) with adjustable softness and an "organic warp". Rendered on
  the GPU with dithering, so there is no visible banding.
- **Palettes**: pick or paste HEX colors, lock the ones you like, or generate cohesive palettes
  in OKLCH: analogous, complementary, split-complementary, triadic, tetradic or monochromatic,
  in vibrant, retro, pastel, muted, warm, cool, dark or neon moods, or matching the lightness
and saturation of your current colors. Saturation and brightness
  apply live. **Extract from image** clusters an image's colors (k-means in OKLab), shows
  dominant and complementary swatches to choose and tweak, or builds a harmonized palette
  inspired by the image.
- **Spray paint**: any number of layers with a dense core, irregular warped outline, stippled
  falloff and loose droplets, plus optional drips and splatter blobs. Presets: soft aerosol,
  dense spray, rough splatter, fine particles and paint drips. Drag layers on the canvas, resize
  from the corners, rotate with the top knob. Spray colors can automatically complement the
  background.
- **Grain**: fine film grain, coarse grain, colored noise or a paper texture, all procedural.
- **Deterministic**: everything random comes from stored seeds, so a composition saved as JSON
  renders identically every time, at any resolution.

## Running it

No install, server or internet connection needed. Open `index.html` in a current Chrome, Edge
or Firefox (or double-click `run.bat` on Windows, `./run.sh` on macOS/Linux). It needs WebGL2,
which every current desktop browser has with hardware acceleration enabled.

Settings, the last session and saved presets are kept in the browser's local storage. Use
**Presets → Save composition JSON** to keep a composition as a file.

## Using it

| Area | What it does |
| --- | --- |
| Top bar | Canvas size (1920×1080 default, 4K, vertical, square, custom), undo/redo, **Randomize** (palette + layout), **Palette** (new colors, same layout), **Layout** (same colors, new arrangement), presets, batch and export |
| Left panel | Gradient type and geometry, palette swatches (click to edit, Shift+click to lock, right-click for more), stop positions, palette generation, image extraction, blending |
| Canvas | Live preview. Drag spray layers, drag gradient points/handles, double-click to add a spray layer (or a mesh point while the gradient is selected). Hold Shift to snap |
| Right panel | Layers (drag to reorder, eye to hide, lock to keep a layer fixed when randomizing), spray settings for the selected layer, grain and texture |

Locked colors and locked spray layers stay unchanged during randomization and across batch
variations. Double-click a slider label to reset it to its default.

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `P` / `R` / `Shift+R` | Randomize palette / layout / both |
| `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y` | Undo / redo |
| `N`, `Ctrl+D`, `Delete` | Add, duplicate, delete a spray layer |
| `H`, `[` / `]`, arrow keys | Hide, move down / up, nudge (Shift = 10 px) |
| `Tab` / `Esc` | Cycle through layers / select the gradient |
| `G` | Toggle grain |
| `I` (or paste / drop an image) | Extract colors from an image |
| `Ctrl+E`, `Ctrl+B` | Export, batch variations |
| `Ctrl+S`, `Ctrl+O` | Save preset, open composition JSON |
| `?` | Shortcut overview |

Pasting text that contains HEX codes (for example `#e5135f, #f47b37, #17d6c9`) replaces the palette.

## Export

Exports always render at the full canvas size, independent of the preview. Formats: PNG,
JPEG and WebP. Any combination of:

- complete flattened composition
- gradient background only
- all spray layers together on a transparent background
- each spray layer as its own transparent file
- the grain layer on transparency
- the composition settings as JSON

Several files download as one ZIP, or are written straight into a folder you choose
(Chrome/Edge). JPEG has no alpha channel, so transparent layers are saved as PNG when JPEG is
selected.

The grain layer stores light specks as white and dark specks as black with partial alpha, so
it composites correctly with a plain **Normal** blend in Resolve, over any background.
Stacking the gradient, spray and grain files in Resolve reproduces the flattened image, and
each layer can be animated independently.

**Batch** generates a set of variations that share the canvas, palette and look. Choose
whether to vary the layout, the unlocked colors or both (and whether to include the spray
layers), click a thumbnail to open it in the
editor, or export them all (one flat ZIP, files named `_v01`, `_v02`, …). Varied palettes
default to **Match current colors**, which keeps the lightness and saturation of your palette
while changing hues; pick another mood (muted, pastel, vibrant, …) or lower the color intensity
for calmer results.

## Project layout

```
index.html            app shell
css/style.css         dark editor theme
js/engine/            rendering and data, no UI code
  color.js            sRGB / OKLab / OKLCH conversion, gamut mapping, HEX parsing
  random.js           seeded PRNG, periodic noise, even point spreading
  palette.js          harmony + mood palette generation, accent colors
  state.js            composition model, defaults, presets, validation
  randomize.js        palette / layout randomization, built-in presets
  gl.js, shaders.js   WebGL2 context and the gradient, spray and grain shaders
  splatter.js         spray geometry, droplets, blobs and drips
  renderer.js         layer rendering, caching and compositing
  extract.js          k-means image palette extraction
  export.js           encoding, ZIP writer, folder saving
js/ui/                editor UI (store + undo history, panels, canvas handles, dialogs)
js/main.js            bootstrap and app actions
tests/                unit.js (node), smoke.js (headless Chrome), render.html (visual check)
```

The composition is plain JSON (see `js/engine/state.js`). Positions and sizes are relative to
the canvas, so the same composition works at any resolution.

## Tests

```sh
node tests/unit.js      # color math, palettes, randomization, validation
node tests/smoke.js     # drives the real app in headless Chrome/Edge: editing, undo,
                        # 4K layer export, extraction, dragging, shortcuts
```

`smoke.js` finds Chrome or Edge automatically; set `CHROME_PATH` to use another browser.

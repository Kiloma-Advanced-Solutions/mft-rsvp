# Events Board brand assets

## `events-board-logo.svg` — the application logo master

The one source for the Events Board logo (M16 PR 2 S1, approved by the owner
on 2026-12-14). Every raster use derives from this file, since 2026-12-15
through its transparent derivative (below). There is one
design for every size and context, with no simplified small-size variant and
no dark-mode variant. Decisions: [memory/dec_log.md](../../memory/dec_log.md),
2026-12-14, "M16 PR 2".

- **What it is.** A three-quarter view of a standing event board on a
  rounded-square pastel tile. The board has a purple stand, a blue cover, a
  white page, a coral-to-orange header with two metal rings, four agenda
  rows and a raised checkmark. It contains no text. The board is drawn
  25% larger than in the first approved version (M16-D23): the whole board
  group is wrapped in one transform,
  `translate(512.5 512.5) scale(1.25) translate(-512.5 -512.5)`, that scales
  it about the tile's centre, so it fills about 80% of the tile and reads
  better at favicon sizes.
- **Where it came from.** The owner supplied a generated reference image.
  The board in that image was traced, in the image's own pixel coordinates,
  as plain SVG shapes with gradients and blur-based shading. The reference's
  celebration elements (balloons, confetti, a star, a microphone and a ticket)
  were removed, and the parts they hid were reconstructed. The owner's
  organizational icon collection was the secondary style reference. The
  Figma file that holds that collection was not accessible (HTTP 403), so
  only a screenshot of it was used.
- **Self-contained.** No external images, fonts or links: every `url(#…)`
  points to a definition inside the file. The `viewBox` is the tile itself
  (`265 265 495 495`), so the tile reaches every edge, and the corners
  outside its rounded shape are transparent.
- **Do not edit it by hand to restyle it.** A visual change is a new design
  decision, made and recorded first.

## Derived files

| File | Derived how |
|---|---|
| [`events-board-logo-transparent.svg`](events-board-logo-transparent.svg) | The master with its tile removed and its canvas recropped (M16-D30, 2026-12-15). The three background-tile `<rect>`s are removed, and the root `viewBox` is `298.65 297.30 445 445`. That square is centred on the board's full extent, soft shadows included, so nothing is clipped. The three gradients that only the tile used (`bg`, `sheen` and `vign`) are removed with it. Their removal changes no rendered pixel at 16, 32, 48, 64, 256 or 1024 px. Every other line is the master's, including the board's colours, details and intrinsic shadows. The unused blur filter `b14` is also the master's, and is kept. The master itself is unchanged. **This file is the shared source of both rasters below.** |
| [`public/favicon.ico`](../../public/favicon.ico) | Rendered from `events-board-logo-transparent.svg` since 2026-12-15 (M16-D31; before that, from the master). Four images: 16, 32 and 48 px as 32-bit BGRA bitmaps (with an AND mask), and 256 px as PNG. This is the same layout as the Create Next App icon it replaced. It moved from `app/` on 2026-12-23, byte for byte; `app/layout.tsx` links it, with the public prefix. |
| [`emails/images/eventsBoardLogo.ts`](../../emails/images/eventsBoardLogo.ts) | The email header's application logo (M16-D20, D24, D32). Since 2026-12-15 it is rendered from `events-board-logo-transparent.svg`; before that, it came from the master, with the tile. It is a 64×64 RGBA PNG with a transparent background, made the same way, turned into a `data:` URI by `scripts/base64convertor.mts`, and shown at 32×32. It is decorative (`alt=""`, M16-D25), because the header label beside it names the application. |

**How the rasters were made.** No script for this is committed.

1. Each size was rendered from its source SVG (see the table) by the
   `sharp` that Next already installs, at no less than twice the target
   size (at least 1024 px).
2. It was then downscaled once with Lanczos to the exact size, as RGBA PNG.
3. The ICO was packed from those PNGs.
4. The email PNG was turned into its module with `scripts/base64convertor.mts`,
   after the old module was deleted (the script never overwrites).
5. The ICO was checked by decoding it again: exactly four entries, the right
   sizes, alpha preserved, and each entry identical to its PNG pixel for
   pixel.

**Why the 445 crop (variant C).** Removing the tile enlarges the board
only a little, because the board already covers about 80% of the master's
canvas. The visible board grows to 88 × 93% of the icon, 1.11× its size
inside the tile. A 470-unit crop (B) gave 1.05×. C is the largest crop that
clips nothing. Accepted: at 16 and 32 px the anti-aliased ring tips reach
the top edge pixel.

**Why the email logo is transparent too (M16-D32).** On the email's dark
navy header, the tiled logo's pale square read as a separate sticker. The
transparent board sits directly on the navy, as the white organization logo
opposite it does. Its white page, coral header and orange checkmark stand
out more against navy than against the pale tile. In the same 32 px cell it
appears about 1.1× larger. The board's soft ground shadow shows as a faint
glow below it. The header, its 70 px height, the logo's 32×32 cell and its
alignment are unchanged.

To regenerate, repeat those steps. Exports at 128, 512 and 1024 px were made
the same way but are not kept in the repository.

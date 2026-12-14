# Events Board brand assets

## `events-board-logo.svg` — the application logo master

The one source for the Events Board logo (M16 PR 2 S1, approved by the owner
on 2026-12-14). Every raster use is derived from this file. There is one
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
| [`app/favicon.ico`](../../app/favicon.ico) | Four images: 16, 32 and 48 px as 32-bit BGRA bitmaps (with an AND mask), and 256 px as PNG. This is the same layout as the Create Next App icon it replaced. Next serves it through its file convention, at `<base path>/favicon.ico`. |
| [`emails/images/eventsBoardLogo.ts`](../../emails/images/eventsBoardLogo.ts) | The email header's application logo (M16-D20, D24): a 64×64 RGBA PNG made the same way, turned into a `data:` URI by `scripts/base64convertor.mts`, and shown at 32×32. |

**How the rasters were made.** No script for this is committed.

1. Each size was rendered from this SVG by the `sharp` that Next already
   installs, at no less than twice the target size (at least 1024 px).
2. It was then downscaled once with Lanczos to the exact size, as RGBA PNG.
3. The ICO was packed from those PNGs.
4. The ICO was checked by decoding it again: exactly four entries, the right
   sizes, alpha preserved, and each entry identical to its PNG pixel for
   pixel.

To regenerate, repeat those steps. Exports at 128, 512 and 1024 px were made
the same way but are not kept in the repository.

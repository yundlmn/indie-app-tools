# Screenshot Framer

Turn app screenshots into App Store and Google Play images: a caption, a
background and a device frame around each one, exported at every required size
in one zip.

- **Slides:** up to 10 (the most the App Store shows), one screenshot each.
  Drop screenshots on the panel or anywhere on the page; dropping one on a slide
  replaces that slide's screenshot. Slides can be reordered and deleted.
- **Captions:** a headline and a subtitle per slide. Words in `*asterisks*` get
  the highlight colour. Text above or below the device, or no text, per slide.
- **Stickers:** emoji and 190 icons (Lucide, ISC; see `THIRD_PARTY.md`) per
  slide, dragged into place on the slide, with size, rotation and (icons) colour.
  Delete or Backspace removes the selected one.
- **Style:** six presets, or a solid, gradient or image background; four fonts
  (system sans, rounded, serif, mono), size, weight, colours, alignment.
- **Devices:** flat iPhone, iPad and Android frames drawn in Canvas 2D (crisp at
  any size), in several colours; or, for iPhone, App Reveal's 3D model rendered
  as a still. Size, tilt, and (3D) turn and lean are set per slide, with "Apply
  to all slides" to copy one slide's to the rest.
- **Export:** a zip with one folder per size, PNGs numbered in order:

  | Device | Sizes |
  |---|---|
  | iPhone | 6.9″ 1320×2868 (required), 6.5″ 1284×2778 |
  | iPad | 13″ 2064×2752 |
  | Android | Google Play phone 1080×1920 |

  The layout is relative to the output width, so one design renders at each
  size. PNGs are written without an alpha channel, which App Store Connect
  requires (`../shared/files.js`).
- **Saved in the browser:** the project and its screenshots are kept in
  IndexedDB, so a reload brings everything back. Nothing is uploaded.

## Files

- `src/render.js`: lays out and draws one slide at any size
- `src/devices.js`: device sizes and the flat frames
- `src/phone3d.js`: the 3D iPhone (three.js, loaded only when 3D is picked)
- `src/stickers.js`: emoji list, drawing and hit-testing stickers
- `src/presets.js`: style presets and new projects
- `src/store.js`: IndexedDB storage
- `src/main.js`: the page

The 3D phone is "iPhone 18 Pro Max" by Ranguel, CC BY 4.0 (see
`THIRD_PARTY.md`); credit it where screenshots made with the 3D option are
published.

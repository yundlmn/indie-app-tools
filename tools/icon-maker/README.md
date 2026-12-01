# Icon Maker

Design an app icon in the browser and export every size.

- **Background:** solid, linear or radial gradient, or a four-colour mesh.
- **Layers:** symbols (190 from Lucide, outline or filled, adjustable weight),
  shapes (circle, rounded square, pill), emoji, up to 3 letters of text, or
  your own image. Move, resize, rotate, fade, reorder, hide, copy.
  Drag the preview to move the selected layer; scroll to resize it.
- **Glass, per layer:** highlight (top sheen and a bright rim), frost (the
  background blurred through the layer, like frosted glass), frost blur,
  shadow and depth.
- **Appearances:** default, dark (on a backdrop you choose) and tinted
  (greyscale, previewed with a tint colour), like iOS home screen modes.
- **Previews:** the icon on a home screen among other apps, and at 180 → 40 px,
  with the iOS rounded-square or Android circle outline.
- **Export (.zip):** an Xcode `AppIcon.appiconset` (one 1024 size with dark and
  tinted versions, Xcode 16+), the App Store 1024 PNGs, Android launcher icons
  (square and round, mdpi → xxxhdpi) plus the 512 Play Store icon, and web
  icons (favicon.ico, apple-touch-icon, 192, 512).
- **Projects** autosave in the browser; save or open them as `.icon.json`.

iOS and App Store files are written as RGB PNGs without an alpha channel, which
App Store Connect requires (the browser's own PNG export always adds one).

## Files

- `src/render.js`: draws an icon from a project (layers, glass, appearances, masks)
- `src/export.js`: the file set, Contents.json, ICO and RGB PNG encoders, a minimal zip writer
- `src/templates.js`: starting designs and layer defaults
- `src/symbols.js`: the Lucide symbols as path data (ISC, see `THIRD_PARTY.md`)
- `src/main.js`: the editor

# Carousel Maker

Make carousels for Instagram, LinkedIn and Threads to promote an app: big-text
slides, screenshots in device frames, stickers, slide numbers and your handle.

It's Screenshot Framer's editor in carousel mode (`<body data-mode="carousel">`,
see `../screenshot-framer/src/mode.js`), so everything there works here too:
per-slide style, layout and device position, presets, emoji and icon stickers,
flat or 3D phones, and the project kept in this browser (its own, separate from
Screenshot Framer's). What carousel mode adds:

- **Formats:** post 4:5 (1080×1350, what Instagram, Threads and LinkedIn show
  best), square (1080×1080) or story 9:16 (1080×1920).
- **Big text:** a layout with just the caption, larger, for cover, tip and
  call-to-action slides.
- **Slide numbers and handle:** "2/6 →" and "@yourapp" at the bottom of every
  slide, optional.
- **Up to 20 slides**, Instagram's limit.
- **Export:** numbered PNGs in a zip, or one PDF with a page per slide, which
  is how LinkedIn posts carousels (as a document). The PDF is written in the
  browser (`../shared/pdf.js`).

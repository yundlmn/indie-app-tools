# App Reveal

Local web app: background image + screen recording → 3D phone reveal MP4 (1080×1920, H.264).

## Setup

1. Install dependencies: `npm install`
2. *(Optional)* **Add your own phone models.** The app works out of the box with a bundled
   iPhone 18 Pro Max (CC-BY model, tinted to each colour). To use other models, put any `.glb`
   files into `public/app-reveal/models/`. Each one appears as its own model in the **Phone** switch
   (named after the file); the dev server picks up new files without a restart. Model files
   there are kept out of git, so check the model's license before sharing a copy.

   The app finds the screen by name: the model needs a part whose material or object name
   contains `Screen`, `Display`, `OLED` or `LCD`. If it can't find one, the error lists the
   model's material names so you can see what to rename (in Blender, for example).

   **+ Replace with your own .glb** in the app loads a file straight from disk instead, for a
   quick try without saving it into the project.

   **Detailed per-colour 18 Pro Max:** these Sketchfab files are recognised by name and show up
   as colours of one **18 Pro Max** model. From each page choose *Download › glTF / GLB* (free
   Sketchfab account needed) and save it under the name below:

   | Colour | Sketchfab | Save as |
   |---|---|---|
   | Burgundy | [Apple iPhone 18 Pro Max Burgundy 2026](https://sketchfab.com/3d-models/apple-iphone-18-pro-max-burgundy-2026-604acc18b5d5455d820a16359b45b003) | `public/app-reveal/models/iphone-18-pro-max-burgundy.glb` |
   | Glacier | [Apple iPhone 18 Pro Max Glacier 2026](https://sketchfab.com/3d-models/apple-iphone-18-pro-max-glacier-2026-86dc4a625ae2444c97cf8469a6f6f016) | `public/app-reveal/models/iphone-18-pro-max-glacier.glb` |
   | Black | [Apple iPhone 18 Pro Max Black 2026](https://sketchfab.com/3d-models/apple-iphone-18-pro-max-black-2026-8fd804a9b0ea49249de3f1e0450fbc9c) | `public/app-reveal/models/iphone-18-pro-max-black.glb` |
   | Silver | [Apple iPhone 18 Pro Max Silver 2026](https://sketchfab.com/3d-models/apple-iphone-18-pro-max-silver-2026-d383a366cc9e464ba4b24e5ddb996866) | `public/app-reveal/models/iphone-18-pro-max-silver.glb` |

   Any subset works: each file adds its colour.
3. Run it: `npm run dev` and open http://localhost:5173/app-reveal/

**Changing the pose mid-video:** the *Adjust motion* sliders apply to the whole video until you
add a stop (**+ Stop** next to the timeline). Once there are stops, pause where you want a change
and adjust turn, tilt, roll, position or size (sliders or dragging the preview); that sets the
stop at the playhead, creating one if needed. The phone glides from stop to stop. Drag a stop's
marker to retime it; **− Stop** removes the one under the playhead. Intro speed, sway and spins
always apply to the whole video. **Portrait / Square / Landscape** under Export picks 1080×1920,
1080×1080 or 1920×1080.

**Video speed:** speeds up or slows down the screen recordings (0.25×–4×) and the video's length
follows. Without stops it applies to the whole video; at a stop it runs from that stop until
the next one, so a stretch can play fast and the next one at normal speed.

**Focus:** blurs and slightly dims everything outside a circle, to point at one part of the
app. Turn up **Blur**, then click or tap the phone's screen in the preview to choose the spot;
it's pinned to the screen, so it follows the phone as it moves. Like the pose, blur and spot
size can change at stops, so focus can fade in and out during the video.

**Image mode:** the **Video / Image** switch at the top swaps the recordings for screenshots and
the animation for a still pose (sliders or dragging the preview). Export then downloads a PNG at
1× or 2× size, optionally with a transparent background (the shadow stays). `?mode=image` opens
straight into it.

**Several phones (landscape):** choose 1, 2 or 3 phones under Export; each gets its own screen
recording, trim and island setting in the *Screen recording* section (with three, the first
recording goes in the centre). The phones pop in one after another and share the animation, stops
and model. The video is as long as the longest recording; shorter ones hold their last frame.

Use Chrome (best), Edge or Safari 17+. Export uses WebCodecs and renders frame by frame,
so it's smooth regardless of machine speed. Everything stays in the browser.

- `tools/app-reveal/src/presets.js` — animation presets: pure functions `(t, duration) → pose`
- `tools/app-reveal/src/glbPhone.js` — the phone models: list, colours, loading, screen and island mapping
- `vite.config.js` — lists the `.glb` files in `public/app-reveal/models/` for the app
- `tools/app-reveal/src/phone.js` — shared screen and glass materials, shadow
- `tools/app-reveal/src/exporter.js` — WebCodecs + mp4-muxer export
- `tools/app-reveal/src/frames.js` — reads recordings frame by frame for export (MP4/MOV, H.264/HEVC); other files fall back to seeking
- `?preset=side&t=1.2` freezes the preview on one frame (handy for tuning)

## Phone models

**Built-in (bundled):** "iPhone 18 Pro Max" by Ranguel
(https://sketchfab.com/3d-models/iphone-18-pro-max-00c7189b1cb84cc79dc4d919400f3f03), CC-BY 4.0.
Credit the author wherever videos made with it are published. The copy in
`public/app-reveal/models/builtin-18-pro-max.glb` has the screen wallpaper removed and the normal map
downsized; the app tints it with the colour values of the per-colour models below.

**Per-colour (optional download):** "Apple iPhone 18 Pro Max (Black / Silver / Glacier / Burgundy)
2026" by extraakash (https://sketchfab.com/AakashMansukhani), one file per colour, used as-is. They're
under the **Sketchfab Standard license**: fine for making and publishing videos, but the files can't
be redistributed, so they (like every `.glb` in `public/app-reveal/models/` except the built-in) are in
`.gitignore`.

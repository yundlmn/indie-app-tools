import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

const CODECS = ['avc1.640033', 'avc1.4d0033', 'avc1.42003e'];

export function canExport() {
  return 'VideoEncoder' in window && 'VideoFrame' in window;
}

// Renders frame by frame at a fixed rate, so output timing never depends on
// how fast the machine can draw. renderFrame(t) must resolve with the canvas.
// stats, if given, collects milliseconds spent per step (for ?debug).
// capture({ timestamp, duration }), if given, makes the VideoFrame instead of
// reading the canvas directly.
export async function exportVideo({ width, height, fps, duration, bitrate = 16e6, renderFrame, capture, onProgress, signal, stats = {} }) {
  if (!canExport()) throw new Error('This browser has no WebCodecs encoder. Use a recent Chrome, Edge or Safari.');

  let config = null;
  for (const codec of CODECS) {
    const c = { codec, width, height, bitrate, framerate: fps };
    if ((await VideoEncoder.isConfigSupported(c)).supported) {
      config = c;
      break;
    }
  }
  if (!config) throw new Error(`No H.264 encoder available for ${width}×${height}.`);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  });
  let encodeError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encodeError = e),
  });
  encoder.configure(config);

  const total = Math.max(1, Math.round(duration * fps));
  const frameUs = 1e6 / fps;
  let painted = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (encodeError) throw encodeError;
      let t0 = performance.now();
      const canvas = await renderFrame(i / fps);
      stats.render = (stats.render ?? 0) + performance.now() - t0;
      t0 = performance.now();
      // The canvas has alpha (for transparent PNGs); video frames are opaque.
      const time = { timestamp: Math.round(i * frameUs), duration: Math.round(frameUs) };
      const frame = capture ? capture(time) : new VideoFrame(canvas, { ...time, alpha: 'discard' });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      stats.capture = (stats.capture ?? 0) + performance.now() - t0;
      t0 = performance.now();
      while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
      stats.encode = (stats.encode ?? 0) + performance.now() - t0;
      onProgress?.((i + 1) / total);
      // Give the page a moment to paint progress now and then: iOS Safari
      // otherwise shows nothing until the export ends.
      if (performance.now() - painted > 100) {
        await new Promise((r) => setTimeout(r, 0));
        painted = performance.now();
      }
    }
    await encoder.flush();
    if (encodeError) throw encodeError;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

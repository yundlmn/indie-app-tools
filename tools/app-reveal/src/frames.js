// Fast, exact video frames for export. Seeking a <video> per frame costs
// ~150 ms; instead the recording's MP4/MOV sample table is read directly and
// its frames decoded in order with WebCodecs, a few ms each.
//
// openFrames(file) resolves with { width, height, frameAt(seconds), close() },
// or rejects when the file or its codec isn't supported here (the caller
// then falls back to seeking). frameAt times must not go backwards.

export async function openFrames(file) {
  if (!('VideoDecoder' in window)) throw new Error('No WebCodecs decoder');
  const track = await readVideoTrack(file);
  const config = { codec: track.codec, codedWidth: track.width, codedHeight: track.height, description: track.description };
  if (!(await VideoDecoder.isConfigSupported(config)).supported) throw new Error(`Can't decode ${track.codec}`);
  return new FrameSource(file, track, config);
}

class FrameSource {
  constructor(file, track, config) {
    this.file = file;
    this.samples = track.samples; // decode order
    this.width = track.width;
    this.height = track.height;
    this.codec = config.codec;
    this.next = 0;
    this.frames = []; // decoded, presentation order
    this.flushed = false;
    this.error = null;
    this.wake = null;
    const poke = () => {
      this.wake?.();
      this.wake = null;
    };
    this.decoder = new VideoDecoder({
      output: (frame) => {
        this.frames.push(frame);
        poke();
      },
      error: (e) => {
        this.error = e;
        poke();
      },
    });
    this.decoder.addEventListener('dequeue', poke);
    this.decoder.configure(config);
  }

  // The frame on screen at time t: the last one starting at or before it.
  async frameAt(t) {
    const us = t * 1e6 + 1;
    for (;;) {
      if (this.error) throw this.error;
      const last = this.frames.at(-1);
      if ((last && last.timestamp > us) || this.flushed) break;
      if (this.next < this.samples.length) {
        // One sample per pass, so the check above stops feeding as soon as t
        // is reached: a decoder that keeps up never fills the queue, and
        // feeding until it did would decode (and hold) the whole recording.
        // A full queue always produces output or a dequeue; with input left
        // the decoder may be holding frames for reordering, so feed again.
        if (this.decoder.decodeQueueSize < 6) await this.feed();
        else await new Promise((r) => (this.wake = r));
      } else {
        await this.decoder.flush();
        this.flushed = true;
      }
    }
    while (this.frames.length > 1 && this.frames[1].timestamp <= us) this.frames.shift().close();
    return this.frames[0] ?? null;
  }

  async feed() {
    const s = this.samples[this.next++];
    const data = await this.file.slice(s.offset, s.offset + s.size).arrayBuffer();
    this.decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: s.time, duration: s.duration, data }));
  }

  close() {
    for (const f of this.frames) f.close();
    this.frames = [];
    if (this.decoder.state !== 'closed') this.decoder.close();
  }
}

// ---------- MP4 / MOV (ISO BMFF) reading ----------

const type4 = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

// Boxes inside [start, end) of a DataView: { type, start (payload), end }.
function boxes(v, start = 0, end = v.byteLength) {
  const out = [];
  let o = start;
  while (o + 8 <= end) {
    let size = v.getUint32(o);
    const type = type4(v, o + 4);
    let header = 8;
    if (size === 1) {
      size = Number(v.getBigUint64(o + 8));
      header = 16;
    } else if (size === 0) size = end - o;
    if (size < header) break;
    out.push({ type, start: o + header, end: Math.min(o + size, end) });
    o += size;
  }
  return out;
}
const child = (v, box, type) => boxes(v, box.start, box.end).find((b) => b.type === type);
const path = (v, box, ...types) => types.reduce((b, t) => b && child(v, b, t), box);

// Finds moov by walking the top-level box headers, so only it is read.
async function readMoov(file) {
  let o = 0;
  while (o + 8 <= file.size) {
    const head = new DataView(await file.slice(o, o + 16).arrayBuffer());
    let size = head.getUint32(0);
    const type = type4(head, 4);
    if (size === 1) size = Number(head.getBigUint64(8));
    else if (size === 0) size = file.size - o;
    if (size < 8) break;
    if (type === 'moov') return new DataView(await file.slice(o, o + size).arrayBuffer());
    o += size;
  }
  throw new Error('No moov box');
}

async function readVideoTrack(file) {
  const v = await readMoov(file);
  const moov = boxes(v)[0];
  const trak = boxes(v, moov.start, moov.end)
    .filter((b) => b.type === 'trak')
    .find((t) => {
      const hdlr = path(v, t, 'mdia', 'hdlr');
      return hdlr && type4(v, hdlr.start + 8) === 'vide';
    });
  if (!trak) throw new Error('No video track');

  // The <video> element applies a rotation matrix; decoded frames don't.
  const tkhd = child(v, trak, 'tkhd');
  const m = tkhd.start + (v.getUint8(tkhd.start) === 1 ? 52 : 40);
  if (v.getInt32(m) !== 0x10000 || v.getInt32(m + 4) !== 0 || v.getInt32(m + 12) !== 0 || v.getInt32(m + 16) !== 0x10000) {
    throw new Error('Rotated video');
  }

  const mdhd = path(v, trak, 'mdia', 'mdhd');
  const timescale = v.getUint32(mdhd.start + (v.getUint8(mdhd.start) === 1 ? 20 : 12));
  const stbl = path(v, trak, 'mdia', 'minf', 'stbl');
  const entry = sampleEntry(v, child(v, stbl, 'stsd'));
  const samples = sampleTable(v, stbl, timescale, editStart(v, trak));
  return { ...entry, samples };
}

// Codec string, size and decoder description from the first sample entry.
function sampleEntry(v, stsd) {
  const e = boxes(v, stsd.start + 8, stsd.end)[0];
  const width = v.getUint16(e.start + 24);
  const height = v.getUint16(e.start + 26);
  const inner = boxes(v, e.start + 78, e.end);
  const avcC = inner.find((b) => b.type === 'avcC');
  const hvcC = inner.find((b) => b.type === 'hvcC');
  const bytes = (b) => new Uint8Array(v.buffer, v.byteOffset + b.start, b.end - b.start).slice();
  const hex = (n) => n.toString(16).padStart(2, '0');
  if (avcC) {
    const d = bytes(avcC);
    return { codec: `${e.type}.${hex(d[1])}${hex(d[2])}${hex(d[3])}`, width, height, description: d };
  }
  if (hvcC) {
    const d = bytes(hvcC);
    const space = ['', 'A', 'B', 'C'][d[1] >> 6];
    const tier = d[1] & 0x20 ? 'H' : 'L';
    const profile = d[1] & 0x1f;
    let compat = ((d[2] << 24) | (d[3] << 16) | (d[4] << 8) | d[5]) >>> 0;
    let reversed = 0;
    for (let i = 0; i < 32; i++) {
      reversed = (reversed << 1) | (compat & 1);
      compat >>>= 1;
    }
    const constraints = [...d.slice(6, 12)];
    while (constraints.length && constraints.at(-1) === 0) constraints.pop();
    const parts = [`${space}${profile}`, (reversed >>> 0).toString(16), `${tier}${d[12]}`, ...constraints.map((c) => c.toString(16))];
    return { codec: `${e.type}.${parts.join('.')}`, width, height, description: d };
  }
  throw new Error(`Unsupported codec ${e.type}`);
}

// Media time where presentation starts (edit list), in track timescale units.
function editStart(v, trak) {
  const elst = path(v, trak, 'edts', 'elst');
  if (!elst) return null;
  const version = v.getUint8(elst.start);
  const count = v.getUint32(elst.start + 4);
  for (let i = 0, o = elst.start + 8; i < count; i++, o += version === 1 ? 20 : 12) {
    const mediaTime = version === 1 ? Number(v.getBigInt64(o + 8)) : v.getInt32(o + 4);
    if (mediaTime >= 0) return mediaTime;
  }
  return null;
}

// Every sample's file position, size, presentation time (µs) and key flag,
// in decode order.
function sampleTable(v, stbl, timescale, start) {
  const box = (t) => child(v, stbl, t);

  const stsz = box('stsz');
  const fixed = v.getUint32(stsz.start + 4);
  const count = v.getUint32(stsz.start + 8);
  const size = (i) => (fixed || v.getUint32(stsz.start + 12 + i * 4));

  const co64 = box('co64');
  const stco = co64 ?? box('stco');
  const chunkCount = v.getUint32(stco.start + 4);
  const chunkOffset = (i) => (co64 ? Number(v.getBigUint64(stco.start + 8 + i * 8)) : v.getUint32(stco.start + 8 + i * 4));

  const stsc = box('stsc');
  const runs = [];
  for (let i = 0, n = v.getUint32(stsc.start + 4); i < n; i++) {
    const o = stsc.start + 8 + i * 12;
    runs.push({ first: v.getUint32(o) - 1, perChunk: v.getUint32(o + 4) });
  }

  const deltas = [];
  const stts = box('stts');
  for (let i = 0, n = v.getUint32(stts.start + 4); i < n; i++) {
    const o = stts.start + 8 + i * 8;
    for (let k = 0, c = v.getUint32(o); k < c; k++) deltas.push(v.getUint32(o + 4));
  }

  const offsets = new Array(count).fill(0);
  const ctts = box('ctts');
  if (ctts) {
    // Offsets are read as signed whatever the box version: iOS recordings
    // store negative offsets in version 0 boxes, which read as unsigned would
    // put half the frames ~80 days in. Real offsets never need the top bit.
    let s = 0;
    for (let i = 0, n = v.getUint32(ctts.start + 4); i < n; i++) {
      const o = ctts.start + 8 + i * 8;
      const off = v.getInt32(o + 4);
      for (let k = 0, c = v.getUint32(o); k < c && s < count; k++) offsets[s++] = off;
    }
  }

  const stss = box('stss');
  const keys = stss ? new Set() : null;
  if (stss) for (let i = 0, n = v.getUint32(stss.start + 4); i < n; i++) keys.add(v.getUint32(stss.start + 8 + i * 4) - 1);

  const samples = [];
  let dts = 0;
  let s = 0;
  for (let c = 0; c < chunkCount && s < count; c++) {
    const run = runs.findLast((r) => r.first <= c);
    let o = chunkOffset(c);
    for (let k = 0; k < run.perChunk && s < count; k++, s++) {
      samples.push({ offset: o, size: size(s), cts: dts + offsets[s], delta: deltas[s] ?? 0, key: !keys || keys.has(s) });
      o += size(s);
      dts += deltas[s] ?? 0;
    }
  }
  const zero = start ?? Math.min(...samples.map((x) => x.cts));
  for (const x of samples) {
    x.time = Math.round(((x.cts - zero) / timescale) * 1e6);
    x.duration = Math.round((x.delta / timescale) * 1e6);
  }
  return samples;
}

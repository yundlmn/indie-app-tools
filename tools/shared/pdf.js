// A minimal PDF: one JPEG per page, each page the image's size (1 px = 1 pt).
// That's what LinkedIn wants for a carousel ("document" post).
//   pdf([{ jpeg: Uint8Array, w, h }]) → Blob

const enc = new TextEncoder();

export function pdf(pages) {
  const chunks = [];
  const offsets = [];
  let size = 0;
  const put = (data) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    size += bytes.length;
  };
  // Objects: 1 catalog, 2 page tree, then per page: page, contents, image.
  const object = (n, body) => {
    offsets[n] = size;
    put(`${n} 0 obj\n`);
    for (const part of [].concat(body)) put(part);
    put('\nendobj\n');
  };
  const pageRefs = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');

  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Kids [${pageRefs}] /Count ${pages.length} >>`);
  pages.forEach(({ jpeg, w, h }, i) => {
    const [page, contents, image] = [3 + i * 3, 4 + i * 3, 5 + i * 3];
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${contents} 0 R >>`);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(contents, [`<< /Length ${draw.length} >>\nstream\n`, draw, '\nendstream']);
    object(image, [
      `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      '\nendstream',
    ]);
  });

  const count = 3 + pages.length * 3;
  const xref = size;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

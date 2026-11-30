import * as ili from '../iloveimg.mjs';

export const config = { api: { bodyParser: false }, maxDuration: 60 };

const MAX_UPLOAD = 4 * 1024 * 1024; // batas body fungsi Vercel gratis 4,5 MB

function detectImage(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (buf.length >= 6 && buf.toString('ascii', 0, 4) === 'GIF8') return { ext: 'gif', mime: 'image/gif' };
  return null;
}
function safeBase(name) {
  const base = String(name || 'gambar').split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '').replace(/[^a-zA-Z0-9-_ ]+/g, '').trim().slice(0, 60);
  return base || 'gambar';
}
function parseMultipart(buf, boundary) {
  const marker = Buffer.from('--' + boundary);
  const parts = [];
  let start = 0;
  while (true) {
    const idx = buf.indexOf(marker, start);
    if (idx === -1) break;
    const partStart = idx + marker.length;
    if (buf[partStart] === 45 && buf[partStart + 1] === 45) break;
    const headerEnd = buf.indexOf('\r\n\r\n', partStart);
    if (headerEnd === -1) break;
    const header = buf.toString('utf-8', partStart, headerEnd).replace(/^\r\n/, '');
    const dataStart = headerEnd + 4;
    const next = buf.indexOf(marker, dataStart);
    if (next === -1) break;
    const dataEnd = next - 2;
    const nameM = header.match(/name="([^"]+)"/);
    const fileM = header.match(/filename="([^"]*)"/);
    parts.push({ name: nameM ? nameM[1] : '', filename: fileM ? fileM[1] : null, data: buf.subarray(dataStart, dataEnd) });
    start = next;
  }
  return parts;
}
async function readBody(req, limit) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > limit) throw new Error('File terlalu besar, maksimal 4 MB');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function err(res, code, msg) {
  res.status(code).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: msg }));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return err(res, 405, 'Metode tidak didukung');
  const ct = req.headers['content-type'] || '';
  const bMatch = ct.match(/multipart\/form-data; boundary=(.+)$/);
  if (!bMatch) return err(res, 400, 'Format upload tidak dikenal');
  try {
    const raw = await readBody(req, MAX_UPLOAD + 512 * 1024);
    const parts = parseMultipart(raw, bMatch[1].trim());
    const filePart = parts.find(p => p.name === 'file' && p.filename);
    const multPart = parts.find(p => p.name === 'multiplier');
    const multiplier = Number(multPart ? multPart.data.toString('utf-8') : 2);
    if (!filePart || filePart.data.length === 0) return err(res, 400, 'Pilih gambar dulu');
    if (filePart.data.length > MAX_UPLOAD) return err(res, 400, 'File terlalu besar, maksimal 4 MB');
    if (![2, 4].includes(multiplier)) return err(res, 400, 'Pilihan upscale cuma 2x atau 4x');
    const detected = detectImage(filePart.data);
    if (!detected) return err(res, 400, 'File ini bukan gambar JPG, PNG, WebP, atau GIF');
    const cleanName = safeBase(filePart.filename) + '.' + detected.ext;
    const r = await ili.upscaleImage([{ name: cleanName, data: Buffer.from(filePart.data), mime: detected.mime }], multiplier);
    if (!r || !r.data || r.data.length === 0) throw new Error('Hasil kosong dari server pemroses');
    const out = Buffer.from(r.data);
    const outDetected = detectImage(out);
    const outExt = outDetected ? outDetected.ext : (r.outputExtensions && r.outputExtensions[0]) || detected.ext;
    const outMime = outDetected ? outDetected.mime : detected.mime;
    const outName = safeBase(filePart.filename) + `_upscaled_${multiplier}x.` + outExt;
    res.status(200);
    res.setHeader('Content-Type', outMime);
    res.setHeader('Content-Length', out.length);
    res.setHeader('Content-Disposition', `inline; filename="${outName}"`);
    res.setHeader('X-Filename', outName);
    res.setHeader('X-Input-Bytes', String(filePart.data.length));
    res.setHeader('X-Multiplier', String(multiplier));
    res.setHeader('Cache-Control', 'no-store');
    return res.end(out);
  } catch (e) {
    return err(res, 400, 'Upscale gagal diproses, coba lagi. Detail: ' + (e.message || String(e)).slice(0, 200));
  }
}

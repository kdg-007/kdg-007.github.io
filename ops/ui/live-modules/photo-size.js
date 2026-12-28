// Photos added to a note are shrunk to a sensible size unless the person chose
// to keep full-size originals (Settings → Photos in notes).
//
// - The picture keeps its proportions: width and height are scaled by the same
//   factor, so nothing is stretched or cropped.
// - The phone's rotation is honoured (an <img> draws the picture upright).
// - Small pictures, GIFs (they may move) and anything that cannot be decoded
//   are kept exactly as they are; the original is also kept whenever the
//   shrunk copy would not be smaller.
export const PHOTO_SIZE_KEY = 'keepit-photo-size';
export const PHOTO_EDGE = 2560;

export function photoSizePreference(storage = globalThis.localStorage) {
  try { return storage?.getItem(PHOTO_SIZE_KEY) === 'original' ? 'original' : 'fit'; } catch { return 'fit'; }
}

export function setPhotoSizePreference(value, storage = globalThis.localStorage) {
  try { storage?.setItem(PHOTO_SIZE_KEY, value === 'original' ? 'original' : 'fit'); } catch {}
}

// The scaled size for a picture of w × h: same proportions, longest side at most `edge`.
export function fittedSize(w, h, edge = PHOTO_EDGE) {
  if (!(w > 0 && h > 0)) return null;
  const scale = Math.min(1, edge / Math.max(w, h));
  return {width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale};
}

function renamed(name, type) {
  const base = String(name || 'Image').replace(/\.(heic|heif|jpe?g|png|webp|avif|tiff?)$/i, '');
  return base + (type === 'image/png' ? '.png' : '.jpg');
}

async function decode(file, doc) {
  const url = URL.createObjectURL(file);
  try {
    const img = doc.createElement('img');
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // The decoded picture stays usable for drawing after the URL is released.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export async function fitPhoto(file, {edge = PHOTO_EDGE, quality = 0.85, preference = photoSizePreference(), document: doc = globalThis.document} = {}) {
  if (preference === 'original' || !(file instanceof Blob) || !doc) return file;
  if (/gif|svg/i.test(file.type)) return file;
  let img;
  try { img = await decode(file, doc); } catch { return file; }
  const size = fittedSize(img.naturalWidth, img.naturalHeight, edge);
  if (!size) return file;
  const reencodable = /jpe?g|png|webp/i.test(file.type);
  if (size.scale === 1 && reencodable && file.size <= 1.5 * 1024 * 1024) return file;
  const type = /png/i.test(file.type) ? 'image/png' : 'image/jpeg';
  const canvas = doc.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const g = canvas.getContext('2d');
  if (!g) return file;
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, size.width, size.height); }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, size.width, size.height);
  // Release the full-size decoded photo before encoding (a 24 MP photo is about 100 MB decoded).
  img.removeAttribute('src');
  const out = await new Promise(done => canvas.toBlob(done, type, quality));
  // Release the canvas memory straight away (iPhone Safari keeps it otherwise),
  // and give the browser a moment to reclaim memory before the next photo.
  canvas.width = canvas.height = 0;
  await new Promise(done => setTimeout(done, 30));
  if (!out || !out.size || out.size >= file.size) return file;
  return new File([out], renamed(file.name, type), {type, lastModified: file.lastModified || Date.now()});
}

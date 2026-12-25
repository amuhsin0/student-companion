// Photos chosen on this device, made smaller here before they are sent. A phone's photo is 3–12 MB; a page of notes or a
// whiteboard reads just as well at a tenth of that, and it uploads on a slow connection.

/** An error shaped like the API's, so it is shown in the reader's language. */
export const fail = (message: string) => Object.assign(new Error(message), { body: { message } });

export interface Shot { blob: Blob; width: number; height: number }

/** iPhones and some Samsung phones save photos as HEIC, which only some browsers can open. */
async function isHeic(file: Blob) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...b.slice(4, 12));
  return text.startsWith('ftyp') && /hei|hev|mif1|msf1/.test(text.slice(4));
}

/** A picture this browser can draw. */
export async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // Some browsers open more kinds of picture in an <img> than here.
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    // Not one this browser can open by itself.
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  if (await isHeic(file)) {
    // About 3 MB of decoder, fetched only for the people who need it.
    const { heicTo } = await import('heic-to/csp');
    return (await heicTo({ blob: file, type: 'bitmap' }).catch(() => {
      throw fail('Choose a photo (JPG, PNG, WebP, GIF or HEIC)');
    })) as ImageBitmap;
  }
  throw fail('Choose a photo (JPG, PNG, WebP, GIF or HEIC)');
}

export const sizeOf = (p: ImageBitmap | HTMLImageElement) => (p instanceof HTMLImageElement ? { w: p.naturalWidth, h: p.naturalHeight } : { w: p.width, h: p.height });

async function draw(picture: ImageBitmap | HTMLImageElement, longest: number, quality: number): Promise<Shot> {
  const { w, h } = sizeOf(picture);
  const k = Math.min(1, longest / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const c = canvas.getContext('2d')!;
  // JPEG has no transparency: what was see-through becomes white, not black.
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.imageSmoothingQuality = 'high';
  c.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
  if (!blob) throw fail('Choose a photo (JPG, PNG, WebP, GIF or HEIC)');
  return { blob, width: canvas.width, height: canvas.height };
}

/** A course's cover: wide enough for the banner, and always redrawn, so it carries no place or camera details. */
export async function coverPhoto(file: Blob): Promise<Blob> {
  const picture = await decode(file);
  return (await draw(picture, 1400, 0.82)).blob;
}

/** A person's own photo: the middle of it, square, redrawn small. */
export async function facePhoto(file: Blob): Promise<Blob> {
  const picture = await decode(file);
  const { w, h } = sizeOf(picture);
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(640, side);
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.imageSmoothingQuality = 'high';
  // Faces are above the middle of a tall photo.
  c.drawImage(picture, (w - side) / 2, (h - side) * 0.35, side, side, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
  if (!blob) throw fail('Choose a photo (JPG, PNG, WebP, GIF or HEIC)');
  return blob;
}

const KEEP = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** A photo to keep: redrawn smaller when it is big, with a small preview for the list. */
export async function photoToKeep(file: Blob): Promise<{ blob: Blob; thumb: string | null }> {
  let picture: ImageBitmap | HTMLImageElement;
  try {
    picture = await decode(file);
  } catch (e) {
    // A HEIC photo that will not open here is still kept as it is: it opens on the phone it is saved back to.
    if (await isHeic(file)) return { blob: file, thumb: null };
    throw e;
  }
  const { w, h } = sizeOf(picture);
  const small = file.size <= 1_500_000 && Math.max(w, h) <= 2560 && KEEP.has(file.type);
  const blob = small ? file : (await draw(picture, 2560, 0.85)).blob;
  const thumb = await toBase64((await draw(picture, 360, 0.7)).blob);
  return { blob, thumb: thumb.length <= 60_000 ? thumb : await toBase64((await draw(picture, 240, 0.5)).blob) };
}

export async function toBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

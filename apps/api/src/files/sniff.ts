// What a photo, a recording or a PDF really is, from its first bytes. The name and type a browser sends are not trusted.
import { UnsupportedMediaTypeException } from '@nestjs/common';

export interface Sniffed {
  kind: 'photo' | 'audio' | 'pdf';
  mime: string;
  ext: string;
}

const PHOTOS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic' };
const SOUNDS: Record<string, string> = {
  'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/amr': 'amr', 'audio/mpeg': 'mp3', 'audio/aac': 'aac',
};

/** The type with this name, if it is one that sniff() gives. */
export function typeOf(mime: string): Sniffed | null {
  if (PHOTOS[mime]) return { kind: 'photo', mime, ext: PHOTOS[mime] };
  if (SOUNDS[mime]) return { kind: 'audio', mime, ext: SOUNDS[mime] };
  if (mime === 'application/pdf') return { kind: 'pdf', mime, ext: 'pdf' };
  return null;
}

/** A photo every browser can show, ready to be kept: a course's cover, or a person's own. */
export function shownPhoto(b: Uint8Array): { mime: string; bytes: Uint8Array<ArrayBuffer> } {
  const type = sniff(b);
  if (type?.kind !== 'photo' || type.mime === 'image/heic') throw new UnsupportedMediaTypeException('Choose a photo (JPG, PNG, WebP or GIF)');
  return { mime: type.mime, bytes: new Uint8Array(b) };
}

export function sniff(b: Uint8Array): Sniffed | null {
  const at = (from: number, text: string) => b.length >= from + text.length && [...text].every((ch, i) => b[from + i] === ch.charCodeAt(0));
  if (b.length < 4) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return typeOf('image/jpeg');
  if (b[0] === 0x89 && at(1, 'PNG')) return typeOf('image/png');
  if (at(0, '%PDF-')) return typeOf('application/pdf');
  if (at(0, 'GIF8')) return typeOf('image/gif');
  if (at(0, 'RIFF') && at(8, 'WEBP')) return typeOf('image/webp');
  if (at(0, 'RIFF') && at(8, 'WAVE')) return typeOf('audio/wav');
  if (at(4, 'ftyp')) {
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].some((brand) => at(8, brand))) return typeOf('image/heic');
    // M4A recordings, and what Safari records: an MP4 holding sound.
    return typeOf('audio/mp4');
  }
  // WebM, as Chrome, Edge and Firefox record.
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return typeOf('audio/webm');
  if (at(0, 'OggS')) return typeOf('audio/ogg');
  if (at(0, 'fLaC')) return typeOf('audio/flac');
  if (at(0, '#!AMR')) return typeOf('audio/amr');
  if (at(0, 'ID3')) return typeOf('audio/mpeg');
  // MPEG frames without a tag: AAC (ADTS) has its layer bits at 00, MP3 does not.
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return typeOf('audio/aac');
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return typeOf('audio/mpeg');
  return null;
}

// What a photo or recording really is, from its first bytes. The name and type a browser sends are not trusted.

export interface Sniffed {
  kind: 'photo' | 'audio';
  mime: string;
  ext: string;
}

const photo = (mime: string, ext: string): Sniffed => ({ kind: 'photo', mime, ext });
const audio = (mime: string, ext: string): Sniffed => ({ kind: 'audio', mime, ext });

export function sniff(b: Uint8Array): Sniffed | null {
  const at = (from: number, text: string) => b.length >= from + text.length && [...text].every((ch, i) => b[from + i] === ch.charCodeAt(0));
  if (b.length < 4) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return photo('image/jpeg', 'jpg');
  if (b[0] === 0x89 && at(1, 'PNG')) return photo('image/png', 'png');
  if (at(0, 'GIF8')) return photo('image/gif', 'gif');
  if (at(0, 'RIFF') && at(8, 'WEBP')) return photo('image/webp', 'webp');
  if (at(0, 'RIFF') && at(8, 'WAVE')) return audio('audio/wav', 'wav');
  if (at(4, 'ftyp')) {
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].some((brand) => at(8, brand))) return photo('image/heic', 'heic');
    // M4A recordings, and what Safari records: an MP4 holding sound.
    return audio('audio/mp4', 'm4a');
  }
  // WebM, as Chrome, Edge and Firefox record.
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return audio('audio/webm', 'webm');
  if (at(0, 'OggS')) return audio('audio/ogg', 'ogg');
  if (at(0, 'fLaC')) return audio('audio/flac', 'flac');
  if (at(0, '#!AMR')) return audio('audio/amr', 'amr');
  if (at(0, 'ID3')) return audio('audio/mpeg', 'mp3');
  // MPEG frames without a tag: AAC (ADTS) has its layer bits at 00, MP3 does not.
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return audio('audio/aac', 'aac');
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return audio('audio/mpeg', 'mp3');
  return null;
}

package com.aistudentcompanion.app;

import android.content.Context;
import android.database.Cursor;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.OpenableColumns;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;
import java.util.UUID;

/**
 * Sounds the person picked on this phone (PickSoundActivity): one of its ringtones, or an audio file. Each is copied into the
 * app, so that it still rings when the file is moved or deleted, and before the phone is first unlocked after a restart.
 */
final class OwnSounds {
    /** Their names, "own-1a2b3c4d", are used like those of ZANORA's own sounds. */
    private static final String NAME = "own-[a-z0-9]{8}";
    private static final long BIGGEST = 30L * 1024 * 1024;
    /** A notification makes a short sound: of a whole song only the beginning is kept. */
    private static final int NOTICE_SECONDS = 8;
    private static final int FADE_MS = 1500;

    private static final class TooBig extends IOException {}

    private OwnSounds() {}

    private static File folder(Context c) {
        return new File(c.createDeviceProtectedStorageContext().getFilesDir(), "sounds");
    }

    /** The file of such a sound, or null when there is none of that name. */
    static File file(Context c, String name) {
        if (name == null || !name.matches(NAME)) return null;
        File f = new File(folder(c), name);
        return f.isFile() ? f : null;
    }

    static void forget(Context c, String name) {
        File f = file(c, name);
        if (f != null) f.delete();
    }

    /** Copies a sound into the app. Returns what the page is told: what it is for, and its name or why it cannot be used. */
    static JSONObject add(Context c, String what, Uri from, boolean ringtone) throws JSONException {
        JSONObject out = new JSONObject().put("what", what);
        String name = "own-" + UUID.randomUUID().toString().substring(0, 8);
        File file = new File(folder(c), name);
        try {
            folder(c).mkdirs();
            copy(c, from, file);
            if (length(file) > NOTICE_SECONDS * 1000 && "notice".equals(what)) {
                File whole = new File(folder(c), name + ".whole");
                if (!file.renameTo(whole)) throw new IOException("not renamed");
                try {
                    beginning(whole, file);
                } finally {
                    whole.delete();
                }
            }
        } catch (TooBig e) {
            file.delete();
            return out.put("error", "big");
        } catch (IOException | RuntimeException e) {
            // Not a sound, one this phone cannot play, or one it does not let the app read.
            file.delete();
            return out.put("error", "bad");
        }
        Alarms.addOwn(c, name, title(c, from, ringtone), what);
        return out.put("id", name);
    }

    private static void copy(Context c, Uri from, File to) throws IOException {
        try (InputStream in = c.getContentResolver().openInputStream(from); OutputStream out = new FileOutputStream(to)) {
            if (in == null) throw new IOException("nothing there");
            byte[] part = new byte[64 * 1024];
            long all = 0;
            for (int n; (n = in.read(part)) > 0; ) {
                all += n;
                if (all > BIGGEST) throw new TooBig();
                out.write(part, 0, n);
            }
        }
    }

    /** In milliseconds. Fails when the phone cannot play it: better now than at seven in the morning. */
    private static int length(File file) throws IOException {
        MediaPlayer player = new MediaPlayer();
        try {
            player.setDataSource(file.getPath());
            player.prepare();
            for (MediaPlayer.TrackInfo t : player.getTrackInfo()) {
                if (t.getTrackType() == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO) return player.getDuration();
            }
            throw new IOException("no sound in it");
        } finally {
            player.release();
        }
    }

    private static String title(Context c, Uri from, boolean ringtone) {
        String title = null;
        try {
            if (ringtone) {
                Ringtone r = RingtoneManager.getRingtone(c, from);
                title = r == null ? null : r.getTitle(c);
            } else {
                try (Cursor row = c.getContentResolver().query(from, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (row != null && row.moveToFirst()) title = row.getString(0);
                }
                if (title != null) title = title.replaceFirst("\\.[A-Za-z0-9]{1,5}$", "");
            }
        } catch (RuntimeException e) {
            // Without a name the page calls it a sound from this device.
        }
        title = title == null ? "" : title.trim();
        return title.length() > 60 ? title.substring(0, 60) : title;
    }

    /** Writes the first seconds of a sound as a WAV file, which fades out. */
    private static void beginning(File from, File to) throws IOException {
        MediaExtractor in = new MediaExtractor();
        MediaCodec decoder = null;
        ByteArrayOutputStream sound = new ByteArrayOutputStream();
        int rate;
        int channels;
        try {
            in.setDataSource(from.getPath());
            MediaFormat format = null;
            for (int i = 0; i < in.getTrackCount() && format == null; i++) {
                if (!String.valueOf(in.getTrackFormat(i).getString(MediaFormat.KEY_MIME)).startsWith("audio/")) continue;
                format = in.getTrackFormat(i);
                in.selectTrack(i);
            }
            if (format == null) throw new IOException("no sound in it");
            rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            decoder.configure(format, null, null, 0);
            decoder.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean allRead = false;
            long giveUp = SystemClock.elapsedRealtime() + 20_000;
            while (sound.size() < NOTICE_SECONDS * rate * channels * 2) {
                if (SystemClock.elapsedRealtime() > giveUp) throw new IOException("too slow");
                int free = allRead ? -1 : decoder.dequeueInputBuffer(10_000);
                if (free >= 0) {
                    int n = in.readSampleData(decoder.getInputBuffer(free), 0);
                    allRead = n < 0;
                    decoder.queueInputBuffer(free, 0, Math.max(n, 0), Math.max(in.getSampleTime(), 0), allRead ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                    in.advance();
                }
                int done = decoder.dequeueOutputBuffer(info, 10_000);
                if (done == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat now = decoder.getOutputFormat();
                    rate = now.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    channels = now.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (now.containsKey(MediaFormat.KEY_PCM_ENCODING) && now.getInteger(MediaFormat.KEY_PCM_ENCODING) != AudioFormat.ENCODING_PCM_16BIT) {
                        throw new IOException("not 16 bits");
                    }
                }
                if (done < 0) continue;
                ByteBuffer b = decoder.getOutputBuffer(done);
                byte[] part = new byte[b.remaining()];
                b.get(part);
                sound.write(part);
                decoder.releaseOutputBuffer(done, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
            }
        } finally {
            if (decoder != null) decoder.release();
            in.release();
        }

        byte[] pcm = sound.toByteArray();
        int size = Math.min(pcm.length, NOTICE_SECONDS * rate * channels * 2);
        if (size == 0) throw new IOException("silent");
        ShortBuffer samples = ByteBuffer.wrap(pcm).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
        int last = size / 2;
        int fade = Math.min(last, rate * channels * FADE_MS / 1000);
        for (int i = last - fade; i < last; i++) samples.put(i, (short) ((long) samples.get(i) * (last - i) / fade));
        ByteBuffer head = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        head.put(new byte[] {'R', 'I', 'F', 'F'}).putInt(36 + size).put(new byte[] {'W', 'A', 'V', 'E', 'f', 'm', 't', ' '}).putInt(16)
                .putShort((short) 1).putShort((short) channels).putInt(rate).putInt(rate * channels * 2)
                .putShort((short) (channels * 2)).putShort((short) 16).put(new byte[] {'d', 'a', 't', 'a'}).putInt(size);
        try (OutputStream out = new FileOutputStream(to)) {
            out.write(head.array());
            out.write(pcm, 0, size);
        }
    }
}

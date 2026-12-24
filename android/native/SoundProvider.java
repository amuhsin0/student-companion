package com.aistudentcompanion.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Lets Android read a sound the person picked, for a notification: Android plays those itself, and not the app. Nobody else is
 * given the right to (Notices.useSound).
 */
public class SoundProvider extends ContentProvider {
    /** It ends with the sound's title, because that is what Android's settings show for it. */
    static Uri address(Context c, String name) {
        return new Uri.Builder().scheme("content").authority("com.aistudentcompanion.app.sounds").appendPath(name).appendPath(Alarms.ownTitle(c, name)).build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = getContext() == null || !"r".equals(mode) ? null : OwnSounds.file(getContext(), uri.getPathSegments().isEmpty() ? null : uri.getPathSegments().get(0));
        if (file == null) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "audio/*";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}

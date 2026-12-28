package com.knikt.apltv;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/* (2.3) The channel cards of the TV's Home (Art.card, HomeScreen.java): the Home reads them from here, as it can't read
   APL TV's own files. Pictures only (a logo on a dark tile, or a channel's name), read only, nothing else.
   content://<the app's name>.art/<hash>.png (GitHub's app and a store's have two names, android/app/build.gradle) */
public class ArtProvider extends ContentProvider {
    static String auth(android.content.Context c) { return c.getPackageName() + ".art"; }

    @Override public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (getContext() == null || name == null || !name.matches("[0-9a-f]{40}\\.png") || mode == null || mode.contains("w"))
            throw new FileNotFoundException();
        File f = new File(new File(getContext().getFilesDir(), Art.CARDS), name);
        if (!f.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) { return "image/png"; }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) { return null; }
    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}

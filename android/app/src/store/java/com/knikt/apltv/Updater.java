package com.knikt.apltv;

import android.app.Activity;
import android.content.Context;

/* (2.5.7) The stores' package (make-android.py with the store option): the store updates APL TV, which installs nothing
   itself. The same calls as GitHub's Updater (src/github), all of them without effect: no installer, no message taken
   from another app, nothing for a store to find (Google Play's "Intent Redirection", December 2026). */
final class Updater {
    interface Events { void send(String json); }
    static boolean canInstall(Context c) { return false; }
    static boolean silent(Context c) { return false; }
    static void fetch(Context c, String manifest, String sig, Events ev) { }
    static void allow(Activity a) { }
    static void install(Activity a, Events ev, boolean reopen) { }
}

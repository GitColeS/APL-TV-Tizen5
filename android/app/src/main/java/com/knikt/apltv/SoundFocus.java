package com.knikt.apltv;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

/* (2.5.7) One app speaks at a time: Android's audio focus, asked right before the sound starts and given back when it
   stops. Amazon's rules for Fire TV make it a must (Requirements for Multimedia Apps, 4.1 to 4.9): Alexa answering, a
   notification, another app that starts to play. In Amazon's version only (MainActivity) until it has run on real
   devices: the page's own sounds (the radio of js/radio.js, a call) ask Android for the focus too.
     - for good (another app plays): paused, and the page knows it (as the system's Pause button does);
     - for a moment (Alexa): a movie waits, a live channel and the multiview go on without their sound;
     - lower for a moment (a notification): 30 % of the sound. */
final class SoundFocus implements AudioManager.OnAudioFocusChangeListener {
    interface Ear { void level(float f); void moment(boolean on); void lost(); }

    private final AudioManager am;
    private final Ear ear;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private Object request;                      // AudioFocusRequest, Android 8 and later
    private boolean mine = false;

    SoundFocus(Context c, Ear ear) { am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); this.ear = ear; }

    /* Right before the sound: false when Android says no (a phone call), nothing may play then */
    @SuppressWarnings("deprecation")
    boolean ask() {
        if (mine || am == null) return true;
        int r;
        if (Build.VERSION.SDK_INT >= 26) {
            AudioFocusRequest q = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
                .setWillPauseWhenDucked(true)         // this class lowers the sound itself, on every Android
                .setOnAudioFocusChangeListener(this, ui).build();
            request = q;
            r = am.requestAudioFocus(q);
        } else r = am.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        mine = r == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return mine;
    }

    boolean has() { return mine; }
    void drop() { if (mine) { forget(); ear.level(1f); } }
    /* Given back, the sound left as it is */
    @SuppressWarnings("deprecation")
    void forget() {
        if (!mine || am == null) return;
        mine = false;
        if (Build.VERSION.SDK_INT >= 26) { if (request != null) am.abandonAudioFocusRequest((AudioFocusRequest) request); request = null; }
        else am.abandonAudioFocus(this);
    }

    @Override public void onAudioFocusChange(int change) {
        ui.post(() -> {
            if (!mine) return;                   // given back in between
            switch (change) {
                case AudioManager.AUDIOFOCUS_GAIN: ear.level(1f); ear.moment(false); break;
                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK: ear.level(0.3f); break;
                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT: ear.moment(true); break;
                case AudioManager.AUDIOFOCUS_LOSS: ear.lost(); break;
            }
        });
    }
}

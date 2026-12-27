# Upstream preview for Tizen 5

This branch is based on upstream APL TV 3.8.1 at `2ce18ee`. The Samsung package configuration uses upstream's Tizen 4–5.5 configuration. Both web update choices in a package built from this branch point to the preview branch. Existing fork packages still check `main`.

## Manual OTA trial

The existing fork updater already accepts a per-session `window.TV_UPDATE_RAW` override from Tizen Web Inspector. When ready to test, set it in the TV app's inspector console and then choose **Settings → Check for Updates** on that TV.

```js
window.TV_UPDATE_RAW =
    "https://raw.githubusercontent.com/GitColeS/APL-TV-Tizen5/upstream-tizen5-preview/app/";
```

This trial replaces the web bundle in the existing installation. It uses the same catalog, preferences, cached files, and installed helper as the fork. Catalog compatibility, the bundle storage limit, and startup on the Q60R need to be verified before using this route with a library you depend on. The current fork updater can discard its previous downloaded bundle if a larger one fails to fit. An OTA trial cannot test upstream's helper-backed catalog storage with the fork's installed helper.

## Full package trial

Build the legacy Samsung WGT using upstream's packaging tools, then sign it for the test TV. That package includes the upstream helper and assets. It uses the same Tizen package ID as the fork, so installation on the same TV is an in-place replacement if the signing credentials are accepted. Verify the saved-library migration and rollback route before installing it on the TV with the original library.

For the comparison, check startup, Live TV tuning, the guide, and player **Stream Info**. When Samsung AVPlay reports a frame rate, upstream shows it beside the resolution under **Picture**.

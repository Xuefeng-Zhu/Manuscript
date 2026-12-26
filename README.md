# Manuscript

Manuscript is a local editor for signed video. Record a draft, replace a passage and keep typed or signed notes attached as the video changes. Editing works without captions or a translation service.

## Open the app

After the first build on macOS, double-click **Open Manuscript.command**. Leave the Terminal window open while you work. The local app uses [127.0.0.1 on port 5196](http://127.0.0.1:5196/). Stop it with Control-C after saving.

From source, use Node.js 22.14 or later and run `npm ci`, `npm run build`, then `npm start`. Replacing a passage needs local `ffmpeg` with libx264 and `ffprobe` on PATH. The server also checks /opt/homebrew/bin. For development run `npm run dev`. The two modes share one address and cannot run simultaneously. Run `npm test` for offline checks. Rebuild after source changes.

## Edit a recording

1. Choose **New project**, name the project and choose **Record original** or select a browser-playable MP4, WebM or MOV. The first revision is optional. Local recordings can be up to 10 minutes and 128 MiB each.
2. Choose how to navigate. A WebVTT or SRT file creates up to 200 passages per recording. Each caption file can be up to 2 MiB. **Review as one passage** keeps the video local and lets you pin notes to the playback position. Optional Sign-Speak translation is described below.
3. Pause on the moment you want to discuss. Type a note or choose **Sign a note**. The camera records silent feedback for up to 30 seconds. You can also import a video of up to 24 MiB, which may contain audio. Wait for **Saved** before closing the tab.
4. Drag the handles, pick a passage or set **Start** and **End** in seconds. Space toggles playback, the arrow buttons step by 1/30 second, **I** and **O** mark the selection and **L** toggles looping. Use **Preview selection** to check that both hands finish moving before the cut.
5. Choose **Replace selection**. Use **Record take** for a silent retake of up to two minutes after a three-second countdown, or choose an existing clip. An optional label identifies the new passage. **Preview replacement** renders a complete video on this Mac. **Replay joins** shows the cut with context. Cancel to discard it or **Apply replacement** to save another version.
6. Pins before the cut stay in place. Pins after it shift by the change in length. Pins inside the cut get an estimated position based on relative time, reopen and show **Check edit**. Play both versions, then choose **Keep position** or move the playhead and choose **Move here**. If another passage changes first, the comparison still reaches back to the last confirmed version. A note without a matching passage stays on the original for manual placement.
7. Use **Undo edit**, **Redo edit** or **Version** to return to an earlier video and its own notes. **Download video** saves the current footage. Edits render as 30 fps H.264 MP4 with a maximum long edge of 1920 pixels. Each replacement re-encodes the video and stores a full copy. The local server uses a temporary directory for processing. Keep the source files and download backups.

## Compare recordings

* **Compare** opens the two-player review. **Playback timing** beside Loop adjusts the lead-in and tail, or the range on each side. Defaults add up to 0.35 seconds before and 2 seconds after, adjusted for nearby cues, detected cuts and clip limits. Manual time ranges override these defaults for the selected group. **Back to editor** returns to the timeline.
* **Add revision** imports a separate complete recording for comparison with the original. Only original-side notes are carried into that comparison. Notes on an edited version stay there. Use **Replace selection** when you want notes to follow a local change.
* Automated alignment compares English words and can group or move captions. “Same” refers to normalized wording. Check facial expression, spatial reference, movement and timing yourself. Use **Edit pairing** or **E** to correct matches. The editor does not translate a new take automatically. A cut through a caption leaves the split fragments unlabeled as “Remaining footage”.

## Preserve or share work

Projects live in IndexedDB in the current browser profile at the exact app address. Another browser, private mode, a different port or a different hostname has a separate library. Clearing site data or running out of storage can lose work. The app has no cloud sync. If saving fails, download a backup before leaving.

* **Projects → Download backup** creates an editable `.manuscript` archive containing every version, recording, note and saved timing. Backups support up to 2 GiB of media per project. **Import backup** creates a separate restored copy. Store backups privately. They contain unencrypted media and may include audio.
* **Export review** saves a standalone HTML report for the current version. It excludes the source recordings. You can include signed feedback. Open the report locally and check its contents before sharing.
* The optional sample is temporary. Use **New project** for work you want to keep.

## Optional translation

The server reads `SIGN_SPEAK_API_KEY` from a private local `.env.local` or its process environment. Keep the service on loopback. Never put secrets in client code. Restart the server after changing credentials. The local-only workflow requires no account.

Sign-Speak IRIS 5 Gaze is available for recordings without captions. Explicitly choosing translation and confirming permission sends the selected recordings including any audio to Sign-Speak. Each translated file is limited to 90 seconds and 32 MiB. Check your promotional balance and provider key cap before using translation. Requests consume credits and the app does not enforce a separate gift-only budget. The server attempts to delete uploads after translation. Canceling cannot undo a charge or guarantee removal. Use only material you are authorized to send.

## Test material

The repository omits recordings and private project backups. A fresh clone works with your own video. Example buttons appear only when the sample media is present under `public/demo/` at build time.

For a camera smoke test in a compatible Chromium browser, place an authorized test video at `public/demo/after.mp4`, run `npm run dev` and open `/qa/camera.html`. **Start test with video** supplies that recording as the camera in that tab only. The browser runs the app's regular MediaRecorder flow. This page is excluded from the production build.

The optional sample uses edited [Sign-Speak developer clips](https://app.theneo.io/sign-speak/sign-speak-api/sample-sentences) and earlier per-clip IRIS 5 Gaze output. The development-only full-length example uses the separate recognition results for the complete edits. These inputs test the workflow and cannot establish accuracy on independently recorded natural signing. Keep test footage and builds containing it local. The sample rebuild script requires the original private test inputs under the sibling work directory.

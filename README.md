# Manuscript

Manuscript is a local editor for signed video. Record a draft, replace a passage and keep typed or signed notes attached as the video changes. Editing works without captions or a translation service.

## Open the app

After the first build on macOS, double-click **Open Manuscript.command**. Leave the Terminal window open while you work. The local app uses [127.0.0.1 on port 5196](http://127.0.0.1:5196/). Stop it with Control-C after saving.

From source, use Node.js 22.14 or later and run `npm ci`, `npm run build`, then `npm start`. Replacing a passage needs local `ffmpeg` with libx264 and `ffprobe` on PATH. The server also checks /opt/homebrew/bin. For development run `npm run dev`. The two modes share one address and cannot run simultaneously. Run `npm test` for offline checks. Rebuild after source changes.

## Try the offline sample

Choose **Try a sample edit** for a short ASL guide to Haldarsvík. No camera, key, upload or live translation is needed. **Preview sample swap** uses FFmpeg to move the walk before the marble doves and replace it with a different recording. After **Apply replacement**, the note on the doves moves from 6 to 15 seconds. The question about the half hour needs your review. Choose **Review match**, watch both takes and select the phrase. **Confirm phrase** saves the location. Use **Resolve** separately. Undo and redo the edit to compare versions.

The recordings and adapted reference captions come from [2M-Flores-ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See [ASL-CREDITS.md](ASL-CREDITS.md) for source links, contributors and edits. This exercise tests editing and review. It does not measure ASL recognition accuracy.

## Edit a recording

1. Choose **New project**, name the project and choose **Record original** or select a browser-playable MP4, WebM or MOV. The first revision is optional. Local recordings can be up to 10 minutes and 128 MiB each.
2. Choose how to navigate. A WebVTT or SRT file creates up to 200 passages per recording. Each caption file can be up to 2 MiB. **Review as one passage** keeps the video local and lets you pin notes to the playback position. Optional Sign-Speak translation is described below.
3. Pause on the moment you want to discuss. Type a note or choose **Sign a note**. The camera records silent feedback for up to 30 seconds. You can also import a video of up to 24 MiB, which may contain audio. Wait for **Saved** before closing the tab.
4. Drag the handles, pick a passage or set **Start** and **End** in seconds. Space toggles playback, the arrow buttons step by 1/30 second, **I** and **O** mark the selection and **L** toggles looping. Use **Preview selection** to check that both hands finish moving before the cut.
5. Choose **Replace selection**. Use **Record take** for a silent retake of up to two minutes after a three-second countdown, or choose an existing clip. An optional label identifies the new passage. **Preview replacement** renders a complete video on this Mac. **Replay joins** shows the cut with context. Cancel to discard it or **Apply replacement** to save another version.
6. In the preview, **Translate this take** optionally sends just the new take to Sign-Speak. Wait for the phrases before applying. Otherwise you can apply the edit locally. Pins before the cut stay in place. Pins after it shift by the change in length. Pins in the replacement reopen for review.
7. Use **Undo edit**, **Redo edit** or **Version** to return to an earlier video and its own notes. **Download video** saves the current footage. Edits render as 30 fps H.264 MP4 with a maximum long edge of 1920 pixels. Each replacement re-encodes the video and stores a full copy. The local server uses a temporary directory for processing. Keep the source files and download backups.

## Follow notes across a retake

With translation enabled for a take, the editor shifts phrase timestamps by the insertion time. It compares old captions, typed feedback and the new English phrases in your browser. A local language model (`@ternlight/base`) loads from the app on demand. Signed feedback uses its source caption. The app does not translate the feedback video. Keep the old captions or translate the original when you first import it if you want that context.

* **Auto-matched** means a clear match moved the pin to the start of a phrase. Use **Change phrase** to correct it. Matching is a navigation aid. Check the signing before resolving a note.
* **Suggested** offers a candidate to approve. **Needs confirmation** leaves the choice open. Both positions are provisional. Choose **Review match**, compare the recordings, pick the appropriate new phrase and choose **Confirm phrase**. For ambiguous questions, no answer is preselected. If none applies, leave the note pending or place the playhead manually and choose **Move here**. Confirmation and resolution are separate actions.
* Without translation, **Check edit** compares a proportional estimate to the earlier recording. Choose **Keep position** or **Move here**. If another passage changes first, the comparison reaches back to the last confirmed version. A note without a corresponding passage stays on the original for manual placement.

The matching model works on short English text. Even a confident match cannot verify handshape, expression or spatial reference. A translation with unusable timestamps can only identify the whole take. Replaying the same preview does not make another request. Retrying a failed request may use more credits.

## Compare recordings

* **Compare** opens the two-player review. **Playback timing** beside Loop adjusts the lead-in and tail, or the range on each side. Defaults add up to 0.35 seconds before and 2 seconds after, adjusted for nearby cues, detected cuts and clip limits. Manual time ranges override these defaults for the selected group. **Back to editor** returns to the timeline.
* **Add revision** imports a separate complete recording for comparison with the original. Only original-side notes are carried into that comparison. Notes on an edited version stay there. Use **Replace selection** when you want notes to follow a local change.
* Automated alignment compares English words and can group or move captions. “Same” refers to normalized wording. Check facial expression, spatial reference, movement and timing yourself. Use **Edit pairing** or **E** to correct matches. A cut through a caption labels the split fragments “Remaining footage”.

## Preserve or share work

Projects live in IndexedDB in the current browser profile at the exact app address. Another browser, private mode, a different port or a different hostname has a separate library. Clearing site data or running out of storage can lose work. The app has no cloud sync. If saving fails, download a backup before leaving.

* **Projects → Download backup** creates an editable `.manuscript` archive containing every version, recording, note and saved timing. Backups support up to 2 GiB of media per project. **Import backup** creates a separate restored copy. Store backups privately. They contain unencrypted media and may include audio.
* **Export review** saves a standalone HTML report for the current version. It excludes the source recordings. You can include signed feedback. Open the report locally and check its contents before sharing.
* The additional development-only comparison example is temporary. Use **New project** for work you want to keep.

## Optional translation

The server reads `SIGN_SPEAK_API_KEY` from a private local `.env.local` or its process environment. Keep the service on loopback. Never put secrets in client code. Restart the server after changing credentials. The local-only workflow requires no account.

Sign-Speak IRIS 5 Gaze is available for recordings without captions. Explicitly choosing translation and confirming permission sends the selected recordings including any audio to Sign-Speak. Each translated file is limited to 90 seconds and 32 MiB. Check your promotional balance and provider key cap before using translation. Requests consume credits and the app does not enforce a separate gift-only budget. The server attempts to delete uploads after translation. Canceling cannot undo a charge or guarantee removal. Use only material you are authorized to send.

## Test material

A fresh clone includes only the licensed practice videos. Your recordings and project backups stay private. Production builds allow only the application mark and two practice clips from the public directory. The additional local comparison examples require `npm run dev` and files in `public/demo/`.

For a camera smoke test in a compatible Chromium browser, place an authorized test video at `public/demo/after.mp4`, run `npm run dev` and open `/qa/camera.html`. **Start test with video** supplies that recording as the camera in that tab only. The browser runs the app's regular MediaRecorder flow. This page is excluded from the production build.

The local comparison example uses edited [Sign-Speak developer clips](https://app.theneo.io/sign-speak/sign-speak-api/sample-sentences) and earlier per-clip IRIS 5 Gaze output. The development-only full-length example uses the separate recognition results for the complete edits. These inputs test the workflow and cannot establish accuracy on independently recorded natural signing. Keep test footage and builds containing it local. The sample rebuild script requires the original private test inputs under the sibling work directory.


## Build a private review copy

From a clean checkout, run `npm ci`, `npm test`, and `npm run build`. Use a new absolute output directory outside this checkout.

```sh
node scripts/reviewer/package.mjs "$PWD" "$HOME/Manuscript-review" "$(git rev-parse --short HEAD)"
node scripts/reviewer/smoke.mjs "$HOME/Manuscript-review" --render
```

The packager includes a bundled loopback server, production assets, licenses, ASL-CREDITS.md and START-HERE.md. Check the output before sharing. Reviewers need Node and FFmpeg but no package install. The review server ignores .env files and disables translation unless explicitly started with `--live` and an authorized reviewer key in the environment.

## Hosted judging build

The Fly deployment has a separate target. Run the following from a clean checkout with installed dependencies, Node and FFmpeg. Inspect the new folder before deploying. Only this isolated build folder belongs in the remote Docker context.

```sh
npm run build -- --mode hosted
node scripts/reviewer/package.mjs "$PWD" "$HOME/Manuscript-fly" "$(git rev-parse --short HEAD)" --hosted
```

The hosted server expects the fixed HTTPS origin in `scripts/fly/serve.mjs`. The practice swap downloads a pre-rendered FFmpeg edit with reference captions. Review and note relocation run in the browser. Personal previews instead upload the draft and take after consent. Temporary files are removed after each job. Edits accept up to 90 seconds, 1080p and 32 MiB per video, including the output. One edit can run at a time, with six attempts per minute per process.

Live translation requires both `SIGN_SPEAK_API_KEY` and a separate random 32-character lowercase hex `MANUSCRIPT_ACCESS_CODE` in Fly Secrets. Share the access code privately only with authorized reviewers. It unlocks provider usage. Hosted translation accepts one job at a time and two attempts per minute per process. These counters reset on restart. Keep a separate provider credit limit. No credentials are needed to try the sample or edit with your own captions.

Use a single shared 1 GB Machine with auto-stop and auto-start, zero minimum running Machines, shared IPv4 and no volume. Build with `npm run build` again before using the local preview.

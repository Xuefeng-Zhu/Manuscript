# Manuscript offline review

Re-sign a passage and keep the feedback attached to it. This guide is for the **prebuilt folder** containing `launch.mjs` and `start.sh`. If you cloned the source repository, follow the [source setup instructions](https://github.com/Xuefeng-Zhu/Manuscript#run-locally).

## Start locally on a Mac

This is a prebuilt app. You need **Node.js 22.14 or newer** and **FFmpeg with libx264 and ffprobe** on your PATH. A current Chrome browser is recommended. No npm install, account, camera, API key or internet connection is required for the sample once those tools are installed.

1. Unzip the whole folder. Open Terminal in that folder and run `sh start.sh`. On macOS you can also use Open Manuscript.command if allowed by your system.
2. Visit http://127.0.0.1:5196/ on this computer. Keep Terminal open. If that port is busy, use `sh start.sh --port 5247` and visit http://127.0.0.1:5247/ instead. Each address has a separate local library.
3. Stop with Control-C. Videos and notes stay in this browser's storage. Backups include the videos. Clearing site data removes local projects.

## Try a sample edit

Choose **Try a sample edit**. The signed guide to Haldarsvík uses two real recordings of the same sentence and English captions adapted from 2M-Flores-ASL. The app uses these reference captions offline. The exercise makes no call to Sign-Speak.

1. Click the note at 6 seconds. It refers to the marble doves. At 25 seconds the guide recommends a half-hour walk.
2. Select **Preview sample swap**. If you changed the range, choose **Select both lines** first. FFmpeg replaces 41 seconds with 34 seconds on your Mac. A different recording of the walk comes first. The doves come second. Choose **Apply replacement**.
3. At the old 6-second mark you now see the walk. Click the doves note to jump to its new position at 15 seconds. The credit note still points to the same frame, seven seconds earlier.
4. Open **Review match** on the question. No phrase is selected. Watch both takes. Select the half-hour walk and **Confirm phrase**. The question now points to 3 seconds and stays open. Choose **Resolve** only when you are satisfied.
5. Try **Undo edit**, **Redo edit** and **Compare**. Download a backup from Projects to import later. Each sample makes a separate copy.

The ASL clips and adapted captions are licensed under CC BY-SA 4.0. See `ASL-CREDITS.md` beside `start.sh` for credits, links and changes. Keep that credit with the material when sharing a sample edit.

## Try your own clip

Choose **New project**. Record or import footage you have permission to use. Add WebVTT or SRT captions for timed passages or review as one passage. You can type or sign a note. Select part of the video, choose **Replace selection**, then record or choose a replacement. Without translation, the editor estimates positions inside the cut and leaves them for review.

## Optional Sign-Speak integration

Live translation is off by default. An authorized reviewer with their own Sign-Speak credits can set SIGN_SPEAK_API_KEY privately in the local environment and launch with `sh start.sh --live`. Never send credentials to anyone. Use a personal project, not the offline exercise. Translation can use credits even if canceled. Only send footage and audio you have permission to share.

For a new project, supply captions or opt into IRIS 5 Gaze on import. On the replacement preview, **Translate this take** sends the new take including any audio to Sign-Speak. The editor requests deletion of the upload after processing. Sign-Speak may retain a copy. Files for translation must be MP4, WebM or MOV up to 90 seconds and 32 MiB. Review and undo do not require recognition. Matching uses English wording and local sentence embeddings. A signed comment uses its source caption. The app does not translate the comment video or verify handshape, expression or spatial reference.

## Keep your work

**Download** saves the current video. **Projects → Download backup** saves the editable project, including original footage, versions and signed notes. Store the unencrypted backup privately. Use **Import backup** to restore it in another browser. Wait for **Saved** before leaving.

The version is printed on launch. Third-party notices are included. Please keep the application build private. The ASL materials have their own license.

# Manuscript
### Re-sign a passage. Keep the feedback that belongs to it.

## Start locally on a Mac

This is a prebuilt app. You need **Node.js 22.14 or newer** and **FFmpeg with libx264 and ffprobe** on your PATH. A current Chrome browser is recommended. No npm install, account, camera, API key or internet connection is required for the sample once those tools are installed.

1. Unzip the whole folder. Open Terminal in that folder and run `sh start.sh`. On macOS you can also use Open Manuscript.command if allowed by your system.
2. Visit http://127.0.0.1:5196/ on this computer. Keep Terminal open. If that port is busy, use `sh start.sh --port 5247` and visit http://127.0.0.1:5247/ instead. Each address has a separate local library.
3. Stop with Control-C. Videos and notes stay in this browser's storage. Backups include the videos. Clearing site data removes local projects.

## Try a sample edit

Choose **Try a sample edit**. The silent animations have fictional English captions. There is no signing or live translation in this exercise.

1. The departure comes first. The meeting place comes second. Look at the two notes at 3.1 and 7.1 seconds.
2. Select **Preview sample swap**. The app uses FFmpeg to replace eight seconds with a six-second take that reverses the ideas. Use **Replay joins** or **Apply replacement**.
3. The departure note follows its caption from 3.1 to 5.0 seconds. At 3.1 seconds the new clip now shows the clock. The closing note keeps its frame and shifts two seconds earlier.
4. Open **Review match** on the question. No phrase is selected. Compare the original with each candidate. Choose “Meet me by the clock.” and **Confirm phrase**. The note now points to 2.0 seconds and stays open. Use **Resolve** only when satisfied.
5. Try **Undo edit**, **Redo edit** and **Compare**. You can download a backup from Projects and import it again. Each new sample makes a separate copy.

## Try your own clip

Choose **New project**. Record or import footage you have permission to use. Add WebVTT or SRT captions for timed passages or review as one passage. You can type or sign a note. Select part of the video, choose **Replace selection**, then record or choose a replacement. Without translation, the editor estimates positions inside the cut and leaves them for review.

## Optional Sign-Speak integration

Live translation is off by default. An authorized reviewer with their own Sign-Speak credits can set SIGN_SPEAK_API_KEY privately in the local environment and launch with `sh start.sh --live`. Never send credentials to anyone. Use a personal project, not the animated exercise. Translation can use credits even if canceled. Only send footage and audio you have permission to share.

For a new project, supply captions or opt into IRIS 5 Gaze on import. On the replacement preview, **Translate this take** sends the new take including any audio to Sign-Speak. The editor requests deletion of the upload after processing. Sign-Speak may retain a copy. Files for translation must be MP4, WebM or MOV up to 90 seconds and 32 MiB. Review and undo do not require recognition. Matching uses English wording and local sentence embeddings. A signed comment uses its source caption. The app does not translate the comment video or verify handshape, expression or spatial reference.

The version is printed on launch. Third-party notices are included. Please keep this review copy private.

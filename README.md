# Manuscript

**Re-sign one passage of a video and keep the feedback attached to it.** Leave a comment in sign language or text, replace a section, then watch both takes side by side to decide where the comment belongs.

[Try the ASL sample](https://manuscript-asl.fly.dev/) · [Watch the 90-second demo with English captions](https://www.youtube.com/watch?v=VnGFm4pZydI) · [Run locally](#run-locally) · [Editor guide](docs/editor.md)

![Manuscript showing two recordings of the same ASL passage at 00:25 and 00:03. Neither phrase is selected for the question “Is the half hour clear?”](docs/images/review-match.png)

*The English captions match. A reviewer can still see differences in facial expression, handshape and timing.* [ASL footage and credits](ASL-CREDITS.md)

## Try an edit

In the [web app](https://manuscript-asl.fly.dev/), choose **Try a sample edit**. You can do this without an account, camera, upload or API key.

1. Jump to **00:06** in the signed travel guide. A reviewer wants to keep the detail about marble doves.
2. Choose **Preview sample swap** and **Apply replacement**. The new take puts the walk through the village first. Go back to **00:06** to see why the old timestamp no longer works.
3. In **Notes**, jump to the doves again. Then open **Review match** on the question about the walk.

| Feedback | Original | Revised | What happened |
| --- | ---: | ---: | --- |
| Keep the detail about the doves. | 00:06 | 00:15 | The note followed the matching caption. |
| Is the half hour clear? | 00:25 | 00:03 | Choose the walk after watching both takes. Neither option starts selected. |
| Keep the source credit visible. | 00:45 | 00:38 | The credit stayed on the same frame. The edit removed seven seconds. |

**Confirm phrase** saves where the question belongs. It stays open until you choose **Resolve**. Try **Undo edit** and **Redo edit** to see the notes return with each version.

The web sample uses a prepared cut and reference captions. Your browser matches the notes. The local sample renders the cut with FFmpeg. Both use [licensed ASL recordings](ASL-CREDITS.md) and make no translation requests.

## Run locally

Use Node.js 22.14 or newer, npm, FFmpeg with `libx264`, and `ffprobe`. We tested the editor in Chrome.

```sh
git clone https://github.com/Xuefeng-Zhu/Manuscript.git
cd Manuscript
npm ci
npm run build
npm start
```

Open [127.0.0.1:5196](http://127.0.0.1:5196/). Keep the terminal open and press Ctrl+C to stop. After the first build on macOS, you can also use **Open Manuscript.command**.

## Working with your own video

Choose **New project** to record or import a draft. Add SRT or WebVTT captions, or choose **Review as one passage** to start without text. Use **Replace selection** to record a retake or import one. You can always review the placement of a note manually.

| Action | Where the video goes |
| --- | --- |
| Preview a personal edit locally | FFmpeg on your computer processes the current draft and the retake. |
| Preview a personal edit on the hosted site | With your permission, the Manuscript server receives the **entire current draft and retake**, including any audio. |
| Choose **Translate this take** | With separate permission, the server sends **only the retake** and its audio to Sign-Speak IRIS 5 Gaze. This uses credits. Signed notes stay in your browser. |

Projects live in this browser at this site address. Use **Projects → Download backup** before clearing site data, changing browsers or moving from the hosted site to a local copy. Backups include unencrypted recordings.

## Further reading

- [Editor guide](docs/editor.md) covers signed notes, retakes, keyboard controls, exports and recovery.
- [How notes follow a retake](DESIGN.md) explains IRIS 5, local matching, manual review and the results of two live tests.
- [Development and deployment](docs/development.md) covers tests, optional translation, offline packages and the hosted build.
- [Media credits and license](ASL-CREDITS.md) lists the recordings, adapted captions and changes.

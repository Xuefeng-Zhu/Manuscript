# Editing and reviewing signed video

[Manuscript](../README.md) · [Try the sample](https://manuscript-asl.fly.dev/) · [Watch the captioned demo](https://www.youtube.com/watch?v=VnGFm4pZydI)

## Start with a draft

Choose **New project**. Give the project a title and select a browser-playable MP4, WebM or MOV file. To film a draft, choose **Record original**. Keep your face and both hands in frame. Camera recordings are silent. Imported videos may include audio.

Choose how you want to navigate the recording.

- **Add captions (optional)** accepts WebVTT or SRT files up to 2 MiB and 200 passages per video. Check that the timestamps belong to this recording.
- **Review as one passage** lets you place notes anywhere on the timeline without captions.
- **Translate with Sign-Speak** sends each chosen recording missing captions to Sign-Speak through the Manuscript server after you give permission. This uses credits. See [translation setup](development.md#optional-translation).

You can add a second version now or later. Choose **Create project** when ready, or **Translate & create project** if you opted into translation.

## Leave a note in sign language or text

Pause at the moment you want to discuss. Under **Notes**, choose **Sign a note**. Enable the camera, record up to 30 seconds, review the clip and select **Save note**. You can also choose a video up to 24 MiB. An imported clip retains its audio even when the player is muted.

For a written comment, type in **Write a note** and select **Add note**. Use the timestamp beside a note to jump back to the recording. Wait for **Saved** before leaving.

## Replace one passage

1. Select a passage or drag the timeline handles. Adjust **Start** and **End** in seconds. Use **Preview selection** to check the lead-in, the end of the movement and the transition to the next sign.
2. Choose **Replace selection**. Use **Record take** for a silent retake or **Choose video** for an existing clip. You can label the new passage.
3. Select **Preview replacement**. On the hosted site, this requires permission to send the **full current draft and retake** with any audio to the Manuscript server. For on-device editing, [run locally](../README.md#run-locally).
4. Use **Replay joins** to check both cuts. Check sound in the preview if either recording contains audio. Choose **Back** to try another take.
5. Optionally choose **Translate this take** before applying. Only this retake and its audio go to Sign-Speak. Wait for the phrases. You can also skip translation and check estimated note positions yourself.
6. Choose **Apply replacement**. Manuscript saves another version. **Undo edit**, **Redo edit** and the **Version** menu let you revisit an earlier cut and its notes.

The practice project has a fixed replacement. If you moved its handles, choose **Select both lines** to restore the sample range. Start a personal project to record your own take.

## Review where feedback landed

![Revised ASL guide paused at 15 seconds. The doves note moved from 6 seconds, the question needs confirmation and the credit shifted to 38 seconds.](images/revised-draft.png)

*The sample after replacement.* [Footage and caption credits](../ASL-CREDITS.md)

| What you see | What to do |
| --- | --- |
| **Auto-matched** | Check the signing. Use **Change phrase** if a different phrase fits better. |
| **Suggested** | Open **Review match** and check the proposed phrase before confirming it. |
| **Needs confirmation** | The displayed time is provisional. Compare both takes and choose a phrase yourself. |
| **Phrase confirmed** | You have set the location. Decide separately whether the edit addresses the comment. |
| **Estimated position** | Open **Check edit**. Keep the estimate with **Keep position**, or pause at a better frame and choose **Move here**. |
| **This moment is not in the current video** | Check the original. If the idea is present elsewhere, put the playhead there and choose **Move here**. |

In **Review match**, choose **Replay both**. The shorter take can stop first. Use **Player controls** to inspect either recording separately. Look at facial expression, handshape, movement and where the signer refers to people or objects in space. Identical English captions can hide a meaningful change.

Choose a phrase and **Confirm phrase** to save its start time. If neither fits, cancel and leave the question open or use **Move here** in the editor. **Resolve** marks the feedback addressed. **Reopen** brings it back.

## Compare complete versions

**Compare** opens the original alongside the current version. **Add revision** imports a separate full recording for comparison and carries over original-side notes. To carry feedback from the current edit into the next cut, use **Replace selection** instead.

- **Same** means the normalized English wording matches. Use **Edit pairing** to correct how passages are grouped.
- **Playback timing** lets you adjust **Lead-in** and **Tail**. Defaults allow up to 0.35 seconds before and 2 seconds after, subject to nearby passages and cuts. Set **Start** or **End** independently on either side to adjust one pairing. Choose **Save timing**. This changes playback only.
- Choose **Back to editor** to edit the video.

### Keyboard controls

Use playback shortcuts outside text fields, dialogs and sliders. In a dialog, use Tab to move between controls and Escape to close it.

| Action | Editor | Compare |
| --- | --- | --- |
| Play or pause | Space | Space |
| Step through the video | ← / → in 1/30-second steps | Comma / period |
| Previous or next passage | Choose a passage under **Passages** | ← / → |
| Loop the selection or passage | L | L |
| Mark the start or end | I / O | — |
| Write a note | Ctrl+Enter or Cmd+Enter to save typed text | N to start |
| Edit pairing or show shortcuts | — | E or ? |

## Save the right file

| Goal | Action | Contents |
| --- | --- | --- |
| Share the current cut | **Download** in the editor | Video only. Check the audio before sharing. |
| Send a review | **Compare → Export review → Download HTML** | A standalone report without the source recordings. You can include signed feedback. Review the file before sending it. |
| Keep editing on another device | **Projects → Download backup**, then **Import backup** on the other device | An editable `.manuscript` copy with versions, media, notes and timing. Imports create a separate project. |

The library uses browser storage, with no cloud sync. A different browser profile, hostname or port has its own library. If a project seems missing, return to the exact address and profile you used. If saving fails, download a backup before closing the tab. Keep your original files. Each edit stores a full render, and a backup can contain up to 2 GiB of **unencrypted** media.

## File limits

| Operation | Limits per video |
| --- | --- |
| Review with captions or as one passage | 10 minutes, 128 MiB |
| Local replacement | 10 minutes, 128 MiB per input and result. Camera retakes run up to 2 minutes. |
| Hosted replacement | 90 seconds, 32 MiB, 1080p per input and result |
| Sign-Speak translation | 90 seconds, 32 MiB. Hosted translation also checks 1080p. |

A file that opens for review can exceed the hosted editing limit. For a longer project, export a backup and import it into the local app. If a file won't play, try an H.264 MP4 that plays in your browser.

# How notes follow a retake

[Manuscript](README.md) · [Editor guide](docs/editor.md) · [Development](docs/development.md)

A note has two independent questions. **Where does it belong now?** And **has the feedback been addressed?** A reviewer can confirm the first without deciding the second. No match automatically resolves feedback.

## Why moving a timestamp fails

In the [sample project](src/practice.mjs), the original is 49 seconds long. The edit replaces the interval from 3 to 44 seconds with a 34-second take. That makes the revision 42 seconds long.

| Passage | Original | Revision |
| --- | --- | --- |
| Opening | 0–3 s | 0–3 s |
| Marble doves | 3–25 s | 15–37 s |
| Village walk | 25–44 s | 3–15 s |
| Credits | 44–49 s | 37–42 s |

A note at 45 seconds shifts to 38 seconds because the entire credit sequence moved seven seconds earlier. That arithmetic fails **inside** the cut. The two ideas changed order. Even scaling the doves note proportionally within the replacement puts it on the walk.

The retake's doves caption starts 12 seconds into the take. The editor adds the insertion point, 3 seconds, and places the note at **15 seconds**. The question “Is the half hour clear?” has two possible destinations. Its preview starts at 3 seconds, but neither choice is selected.

## From a retake to a review decision

1. **Render the cut.** [Retake.jsx](src/Retake.jsx) asks [the splice server](server/splice.mjs) to combine the draft and retake. The server returns the edited video and the actual cut boundaries and durations. The hosted sample downloads a prepared cut instead.
2. **Obtain phrases.** The sample supplies reference captions. For a personal edit, the author can choose **Translate this take**. [translateTake.mjs](src/translateTake.mjs) checks the returned timings against the take. If the translation has text but unusable timing, the reviewer gets one passage covering the take.
3. **Find the source.** [splice.mjs](src/splice.mjs) finds the old caption at the pin. For a signed note, that caption supplies the context. The editor does not interpret the feedback video.
4. **Compare candidates.** [meaning.mjs](src/meaning.mjs) checks normalized wording, then compares short English captions and written feedback with a local sentence embedding model. A question with several candidate phrases goes straight to review. A unique, substantive caption match can move automatically. For less exact matches, the code checks competing phrases, negation, quantities, possible name changes and whether one sentence may have split across phrases.
5. **Check the evidence.** A partial cut, uncertain timing or an already unconfirmed position can downgrade a match. If the model fails to load, the editor can still compare wording. Without new phrases, it estimates a position inside the cut and marks it for review. If it cannot locate the source passage, the note stays available on the original.
6. **Let the reviewer decide.** [CheckEdit.jsx](src/CheckEdit.jsx) plays the two recordings together and stops each at its own boundary. [DocumentPanel.jsx](src/DocumentPanel.jsx) distinguishes **Auto-matched**, **Suggested**, **Needs confirmation** and **Phrase confirmed**. Affected notes reopen. A reviewer can change the phrase or pin a specific frame.

English similarity only helps navigate the video. A signer may change a facial expression or spatial reference while the English stays identical. The comparison view marks a retaken passage for review even if its wording matches.

## What Sign-Speak receives

The browser calls Manuscript. Only the server holds the provider key. [The API handler](server/api.mjs) checks origin and consent, plus the access code for hosted translation. [The Sign-Speak adapter](server/signspeak.mjs) performs these steps for each authorized recording.

| Step | Request | Purpose |
| --- | --- | --- |
| Upload | `POST /v1/files` | Send the selected video and any audio. Poll `GET /v1/files/{id}` if processing is still underway. |
| Translate | `POST /v1/sign/translations` | Submit the file ID to `iris.5.gaze`. |
| Read results | `GET /v1/sign/translations/{id}` | Poll for text and phrase times relative to the uploaded clip. |
| Clean up | `DELETE /v1/files/{id}` | Request deletion after processing. The adapter also attempts to cancel unfinished jobs. |

**Import and replacement are different actions.** An author can opt into translation of an entire uncaptioned original on import. On replacement, only the new take goes to Sign-Speak. For a hosted personal preview, the Manuscript server separately needs the full current draft and retake to render the edit. The hosted sample needs neither upload.

Replaying, confirming, undoing, redoing and restoring a backup do not trigger translation. Retrying translation may consume credits. Deletion requests do not guarantee that the provider retains no copies.

## What we verified

The public ASL sample exercises editing and review with reference captions. The following measurements come from **separate live integration tests** on December 26, 2026, at [commit 6be3390](https://github.com/Xuefeng-Zhu/Manuscript/commit/6be33907198a0c894c3cbbdcd4253a9e44a5f814).

| Retake | Observed behavior |
| --- | --- |
| 4.00 seconds | IRIS 5 returned two phrases. The editor suggested the second for a departure note and left a question unselected. The reviewer placed the question first, reversing the order of the two notes. |
| 4.70 seconds | A signed note followed its matching caption to 7.20 seconds. The note video stayed byte-for-byte identical. |

The two uploads matched the two retake files by SHA-256. Usage increased by **two requests, 8.70 input seconds and 0.174 credits**. Both file deletion requests returned HTTP 200. These results check data flow and note placement on two examples. They cannot establish general ASL recognition accuracy.

To check the decision rules locally without a provider account, run these tests after [installing dependencies](README.md#run-locally).

```sh
node --test test/practice.test.mjs test/meaning.test.mjs test/semantic-edges.test.mjs test/semantic-splice.test.mjs test/translateTake.test.mjs test/signspeak.test.mjs
```

## Interaction and storage

- **Framing.** The editor keeps the complete frame visible. Review puts recordings beside each other when space permits. Each player can finish independently. [Playback bounds](src/bounds.mjs) and [timing controls](src/Timing.jsx) let reviewers include context or trim a replay without cutting the source.
- **Keyboard and visual feedback.** [The editor](src/Desk.jsx) keeps selection handles and numeric time fields together. Review presents a labeled radio group, visible focus and text status alongside icons. Closing the dialog returns focus to the note. See [keyboard controls](docs/editor.md#keyboard-controls).
- **Versions.** [Studio](src/Studio.jsx) keeps each version's video, notes and review state. [The library](src/library.mjs) stores projects in IndexedDB. [Backups](src/archive.mjs) include media. [HTML reviews](src/export.mjs) omit the source recordings and can include signed feedback.
- **Visual conventions.** [Editor styles](src/desk.css) and [note styles](src/documentPanel.css) use a dark canvas, lime actions, lilac selections, Plus Jakarta Sans and tabular times. Preserve the labels and focus indicators when changing colors or layouts.

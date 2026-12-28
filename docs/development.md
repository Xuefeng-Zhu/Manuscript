# Development and deployment

[Manuscript](../README.md) · [Editor guide](editor.md) · [Matching and API design](../DESIGN.md)

## Choose a build

| Goal | Command after `npm ci` | Where a sample swap runs |
| --- | --- | --- |
| Edit source with hot reload | `npm run dev` | Local FFmpeg |
| Run the production UI locally | `npm run build`, then `npm start` | Local FFmpeg |
| Give a reviewer a self-contained folder | [Package an offline copy](#package-an-offline-copy) | Reviewer's FFmpeg |
| Prepare the Fly app | [Build the hosted package](#build-the-hosted-package) | FFmpeg during packaging |

Run commands from the repository root. Use Node.js 22.14 or later and npm. Put FFmpeg with the `libx264` encoder and `ffprobe` on PATH. Check the tools in the same terminal you use to start Manuscript.

```sh
node --version
npm --version
ffmpeg -hide_banner -encoders | grep libx264
ffprobe -version
```

Development and preview both bind to [127.0.0.1:5196](http://127.0.0.1:5196/). Run one at a time. Stop with Ctrl+C. Rebuild after changing source if you use preview. Opening `dist/index.html` directly skips the Node routes used for rendering and translation.

## Verify a checkout

```sh
npm ci
npm test
npm run build
npm start
```

Tests use local fixtures and mock provider responses. They need permission to listen on loopback. No API key is required. The build copies only the application mark and two practice MP4s from `public/`. User projects, test inputs and credentials do not belong in that directory.

For a manual check, open **Try a sample edit** and follow the [three notes](../README.md#try-an-edit). Check that **Confirm phrase** is disabled until a phrase is selected for the question, that confirming leaves the note open, and that **Undo edit** restores the 49-second original. Export and reimport a backup to verify the notes and version history.

For a camera check without filming, put an authorized test recording at `public/demo/after.mp4`. Run `npm run dev` and visit [the camera test](http://127.0.0.1:5196/qa/camera.html) in Chromium. Choose **Start test with video**. The test supplies the video as a camera in that tab. Keep private recordings out of Git. The older development comparison requires separate private inputs. You do not need them to build, test or try the ASL sample.

## Optional translation

Skip this section for the sample, manual review and caption imports. **Live translation uses Sign-Speak credits.** Check the provider account and key limit first. The app has no separate spending cap.

1. For a source checkout, set `SIGN_SPEAK_API_KEY` in the server environment or in a private `.env.local` next to `package.json`. [The example file](../.env.example) shows the variable name. Never put the key in a `VITE_` variable, a browser form or a commit.
2. Restart the local server. Open [the local status endpoint](http://127.0.0.1:5196/api/status). A response of `{"live":true}` means the provider is configured. This check makes no billable request and does not validate the key.
3. Use a personal project with footage you have permission to share. On import, select **Translate with Sign-Speak** for recordings without captions. On an edit, use **Translate this take** in the preview before applying. See [what leaves the device](../DESIGN.md#what-sign-speak-receives).

The browser reads phrase times relative to the take and adds the insertion point locally. A failed request can still consume credits. Check usage before retrying. You can finish an edit without translation and manually place its notes.

## Package an offline copy

Start from a clean checkout with dependencies installed. Use an **absolute output path outside the checkout** whose parent exists. The packager creates the final directory and will refuse to overwrite it.

```sh
npm run build
version=$(git rev-parse --short HEAD)
out="$HOME/Manuscript-review-$version"
node scripts/reviewer/package.mjs "$PWD" "$out" "$version"
node scripts/reviewer/smoke.mjs "$out" --render
```

The smoke test exercises the packaged server in memory and runs a real FFmpeg edit. Expect a 42-second result and no provider requests. Inspect the output before sharing the complete folder. It includes `launch.mjs`, the app, start scripts, credits, dependency notices and [reviewer instructions](../scripts/reviewer/START-HERE.md).

Reviewers still need Node.js and FFmpeg. From the packaged folder they run `sh start.sh`. No npm install is needed. The reviewer server ignores `.env` files. It enables translation only with both `--live` and a private `SIGN_SPEAK_API_KEY` in the process environment.

## Build the hosted package

The hosted target serves the prepared sample and processes personal edits on the server. This command creates a Docker build context on your machine. It does not deploy anything.

```sh
npm run build -- --mode hosted
version=$(git rev-parse --short HEAD)
out="$HOME/Manuscript-fly-$version"
node scripts/reviewer/package.mjs "$PWD" "$out" "$version" --hosted
```

The [packager](../scripts/reviewer/package.mjs) checks the sample file hashes, renders the 42-second revision, and writes the bundled server, assets, notices, [Dockerfile](../scripts/fly/Dockerfile) and [Fly configuration](../scripts/fly/fly.toml). Use only that isolated output directory as the Docker context. Run `npm run build` again before returning to local preview.

- **Origin.** [The hosted server](../scripts/fly/serve.mjs) expects HTTPS at `manuscript-asl.fly.dev` behind the Fly proxy. A different deployment needs a matching host in the server and app name in the Fly configuration before packaging.
- **Storage.** The deployment uses a shared 1 GB machine with automatic start and stop, zero minimum running machines and no persistent volume. The first request after idle time can take a few seconds. Personal renders use temporary files. The browser stores the project.
- **Secrets.** The hosted sample and manual edits work without provider credentials. Hosted translation requires `SIGN_SPEAK_API_KEY` and a separate random 32-character lowercase hexadecimal `MANUSCRIPT_ACCESS_CODE` in Fly Secrets. The reviewer code unlocks credit usage. Share it privately only with authorized reviewers.
- **Capacity.** A process accepts one active personal render and one active translation. The respective limits are six and two attempts per minute. Counters reset on restart. Keep a provider-side credit limit.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Port 5196 is busy | Stop another dev or preview server. A packaged copy can use `sh start.sh --port 5247`. The new address has its own project library. |
| Video opens but preview fails | Check FFmpeg, `libx264` and `ffprobe`. On the hosted site, check the size and duration of the draft, take and **result** against the [file limits](editor.md#file-limits). |
| Translation is unavailable | Check the status endpoint and restart after setting the server key. The offline package also needs `--live`. The hosted site requires a reviewer code. |
| Packager reports a target mismatch | Rebuild with the mode matching the packaging command. Both modes write to `dist/`. |
| A restored project seems missing | Check the browser profile, exact hostname and port. Use **Import backup** to restore a separate copy. |

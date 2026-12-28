import { trustedOrigin } from './access.mjs';
import { execFile } from 'node:child_process';
import { copyFile, writeFile, mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const maxVideoBytes = 128 * 1024 * 1024;
const maxSeconds = 600;
const maxEdge = 1920;
const fps = 30;
const sampleRate = 48_000;
const samplesPerFrame = sampleRate / fps;
const toolPath = [process.env.PATH, '/opt/homebrew/bin'].filter(Boolean).join(':');

class InvalidRequest extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, body) {
  if (res.destroyed || res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

// Settles only once the child has exited, so its files can be removed safely.
function run(command, args, { cwd, signal, timeout, hosted }) {
  if (hosted) {
    timeout = Math.min(timeout, 120_000);
    args = ['-max_alloc', '67108864', ...(command === 'ffmpeg'
      ? ['-cpucount', '1', '-filter_threads', '1', '-filter_complex_threads', '1'] : []), ...args];
  }
  return new Promise((resolve, reject) => {
    let result;
    let closed = false;
    const settle = () => {
      if (!result || !closed) return;
      if (result.error) reject(result.error);
      else resolve(result.stdout);
    };
    const child = execFile(command, args, {
      cwd, signal, timeout, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024,
      env: { PATH: toolPath }
    }, (error, stdout) => {
      result = { error, stdout };
      if (!child.pid) closed = true;
      settle();
    });
    child.once('close', () => { closed = true; settle(); });
  });
}

function readHeaders(headers, hosted) {
  const type = headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/octet-stream') throw new InvalidRequest(415, 'Send the videos as binary data.');
  const sourceText = headers['x-source-bytes'];
  if (!/^[1-9]\d{0,9}$/.test(sourceText ?? '')) throw new InvalidRequest(400, 'The source size is invalid.');
  const sourceBytes = Number(sourceText);
  const length = headers['content-length'] === undefined ? null : Number(headers['content-length']);
  if (hosted && (length === null || length > sourceBytes + 32 * 1024 ** 2 || sourceBytes > 32 * 1024 ** 2)) {
    throw new InvalidRequest(413, 'Each video needs a known size up to 32 MiB.');
  }
  if (sourceBytes > maxVideoBytes || length > sourceBytes + maxVideoBytes) {
    throw new InvalidRequest(413, 'Each video can be up to 128 MiB.');
  }
  if (length !== null && length <= sourceBytes) throw new InvalidRequest(400, 'The new take is missing.');
  const [start, end] = ['x-cut-start', 'x-cut-end'].map(name => {
    if (!/^\d{1,6}(\.\d{1,20})?$/.test(headers[name] ?? '')) {
      throw new InvalidRequest(400, 'The cut times are invalid.');
    }
    return Number(headers[name]);
  });
  if (end < start) throw new InvalidRequest(400, 'The cut must end after it starts.');
  return { sourceBytes, start, end };
}

async function saveInputs(req, dir, sourceBytes) {
  const files = [];
  try {
    for (const name of ['base.bin', 'take.bin']) files.push(await open(join(dir, name), 'wx', 0o600));
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      const split = Math.min(chunk.length, Math.max(0, sourceBytes - size));
      size += chunk.length;
      if (size > sourceBytes + maxVideoBytes) throw new InvalidRequest(413, 'Each video can be up to 128 MiB.');
      if (split) await files[0].writeFile(chunk.subarray(0, split));
      if (split < chunk.length) await files[1].writeFile(chunk.subarray(split));
    }
    if (size <= sourceBytes) throw new InvalidRequest(400, 'The new take is missing.');
  } finally {
    await Promise.all(files.map(file => file.close()));
  }
}

// Names the demuxer explicitly so playlists and other formats are never opened.
async function detectFormat(path) {
  const file = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(64), 0, 64, 0);
    const head = buffer.subarray(0, bytesRead).toString('latin1');
    if (head.startsWith('\x1a\x45\xdf\xa3') && head.includes('webm')) return 'matroska';
    if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(head.slice(4, 8))) return 'mov';
  } finally {
    await file.close();
  }
  throw new InvalidRequest(415, 'Choose an MP4, MOV or WebM video.');
}

const inputArgs = ({ name, format }) => ['-protocol_whitelist', 'file', '-f', format, '-i', `file:${name}`];

async function probe(input, options) {
  const output = await run('ffprobe', [
    '-v', 'error', '-of', 'json', '-show_streams', '-show_format', ...inputArgs(input)
  ], { ...options, timeout: 30_000 });
  return JSON.parse(output);
}

async function findAudioEnd(input, index, startTime, options) {
  const output = await run('ffprobe', [
    '-v', 'error', '-of', 'json', '-select_streams', String(index),
    '-show_entries', 'packet=pts_time,duration_time', ...inputArgs(input)
  ], { ...options, timeout: 60_000 });
  let end = 0;
  for (const packet of JSON.parse(output).packets ?? []) {
    const time = Number(packet.pts_time) + (Number(packet.duration_time) || 0) - startTime;
    if (time > end) end = time;
  }
  return end;
}

const even = value => Math.max(2, 2 * Math.round(value / 2));

function outputSize(video) {
  const [x, y] = (video.sample_aspect_ratio ?? '').split(':').map(Number);
  let width = video.width * (x > 0 && y > 0 ? x / y : 1);
  let height = video.height;
  const rotation = Number(video.side_data_list?.find(data => data.rotation !== undefined)?.rotation) || 0;
  if (Math.abs(Math.round(rotation / 90)) % 2) [width, height] = [height, width];
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

function videoFilter(input, from, to, { width: w, height: h }, label) {
  const wide = `if(lt(abs(dar*${h}/${w}-1),0.02),${w},max(2,2*round(min(${w},${h}*dar)/2)))`;
  const tall = `if(lt(abs(dar*${h}/${w}-1),0.02),${h},max(2,2*round(min(${h},${w}/dar)/2)))`;
  return `[${input.position}:${input.video.index}]fps=${fps}:start_time=0,`
    + `scale=w='${wide}':h='${tall}':out_color_matrix=bt709:out_range=tv,format=yuv420p,`
    + `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:eval=frame,setsar=1,`
    + `tpad=stop=-1:stop_mode=clone,trim=start_frame=${from}:end_frame=${to},setpts=PTS-STARTPTS[${label}]`;
}

function audioFilter(input, from, to, label) {
  const start = from * samplesPerFrame;
  const end = to * samplesPerFrame;
  if (!input.audio) {
    return `anullsrc=r=${sampleRate}:cl=stereo,atrim=end_sample=${end - start},`
      + `aformat=sample_fmts=fltp,asetpts=PTS-STARTPTS[${label}]`;
  }
  return `[${input.position}:${input.audio.index}]aresample=${sampleRate}:async=1:first_pts=0,`
    + 'aformat=sample_fmts=fltp:channel_layouts=stereo,apad,'
    + `atrim=start_sample=${start}:end_sample=${end},asetpts=PTS-STARTPTS[${label}]`;
}

// Recordings may have no duration, so count the 30 fps frames they render.
async function inspect(name, options) {
  const input = { name, format: await detectFormat(join(options.cwd, name)) };
  const { streams = [], format = {} } = await probe(input, options);
  const video = streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  if (!video) throw new InvalidRequest(422, 'A video has no picture.');
  if (!(video.width > 0 && video.height > 0) || Math.max(video.width, video.height) > 8192) {
    throw new InvalidRequest(422, 'A video has unsupported dimensions.');
  }
  const maxInput = options.hosted ? 90 : 2 * maxSeconds;
  if (options.hosted && (Math.max(video.width, video.height) > 1920 ||
      Math.min(video.width, video.height) > 1080 || Number(format.duration) > maxInput + 0.1)) {
    throw new InvalidRequest(413, 'Each video can be up to 90 seconds and 1080p.');
  }
  const progress = await run('ffmpeg', [
    '-v', 'error', '-nostdin', '-progress', 'pipe:1', '-reinit_filter:v', '0', ...inputArgs(input),
    '-map', `0:${video.index}`, '-vf', `fps=${fps}:start_time=0`, '-fps_mode', 'passthrough',
    '-frames:v', String(maxInput * fps + 1), '-f', 'null', '-'
  ], { ...options, timeout: 180_000 });
  let frames = Number([...progress.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1] ?? 0);
  if (!frames) throw new InvalidRequest(422, 'A video has no frames.');
  const audio = streams.find(stream => stream.codec_type === 'audio');
  const audioEnd = audio ? await findAudioEnd(input, audio.index, Number(format.start_time) || 0, options) : 0;
  // Ignore codec padding, but keep sound that outlasts the picture.
  if (audioEnd - frames / fps > 0.03) frames = Math.round(audioEnd * fps);
  if (frames > maxInput * fps) throw new InvalidRequest(413, 'A video is too long.');
  return { ...input, video, audio: audioEnd > 0 ? audio : null, frames };
}

async function render({ start, end }, options) {
  const base = await inspect('base.bin', options);
  const take = await inspect('take.bin', options);
  // Browsers may report a slightly longer duration than the rendered frames.
  if (end > base.frames / fps + 0.5) throw new InvalidRequest(400, 'The cut is outside the video.');
  const from = Math.min(base.frames, Math.round(start * fps));
  const to = Math.min(base.frames, Math.round(end * fps));
  if (to <= from) throw new InvalidRequest(400, 'The cut is too short.');
  const segments = [
    { input: base, from: 0, to: from },
    { input: take, from: 0, to: take.frames },
    { input: base, from: to, to: base.frames }
  ].filter(segment => segment.to > segment.from);
  const frames = segments.reduce((total, segment) => total + segment.to - segment.from, 0);
  if (options.hosted && frames > 90 * fps) throw new InvalidRequest(413, 'The edited video can be up to 90 seconds.');
  if (frames > maxSeconds * fps) throw new InvalidRequest(413, 'The edited video can be up to 10 minutes.');

  const size = outputSize(base.video);
  const hasAudio = !!(base.audio || take.audio);
  const filters = [];
  let labels = '';
  segments.forEach((segment, position) => {
    const input = { ...segment.input, position };
    filters.push(videoFilter(input, segment.from, segment.to, size, `v${position}`));
    labels += `[v${position}]`;
    if (!hasAudio) return;
    filters.push(audioFilter(input, segment.from, segment.to, `a${position}`));
    labels += `[a${position}]`;
  });
  filters.push(`${labels}concat=n=${segments.length}:v=1:a=${hasAudio ? 1 : 0}[joined]${hasAudio ? '[audio]' : ''}`);
  filters.push(`[joined]settb=1/${fps},setpts=N[video]`);

  const outputLimit = options.hosted ? 32 * 1024 ** 2 : maxVideoBytes;
  const budget = Math.floor(outputLimit * 8 * 0.9 / (frames / fps)) - 160_000;
  const bitrate = Math.min(12_000_000, budget);
  await run('ffmpeg', [
    '-v', 'error', '-nostdin',
    ...segments.flatMap(({ input }) => ['-reinit_filter:v', '0', ...inputArgs(input)]),
    '-filter_complex', filters.join(';'), '-map', '[video]',
    ...(hasAudio ? ['-map', '[audio]', '-c:a', 'aac', '-b:a', '160k'] : []),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', String(bitrate), '-bufsize', String(bitrate),
    '-pix_fmt', 'yuv420p', '-r', String(fps), '-colorspace', 'bt709', '-color_range', 'tv',
    '-map_metadata', '-1', '-map_chapters', '-1', '-fs', String(outputLimit),
    '-movflags', '+faststart', '-f', 'mp4', 'file:output.mp4'
  ], { ...options, timeout: 900_000 });
  const path = join(options.cwd, 'output.mp4');
  const result = await probe({ name: 'output.mp4', format: 'mov' }, options);
  const rendered = Number(result.streams?.find(stream => stream.codec_type === 'video')?.nb_frames);
  const { size: bytes } = await stat(path);
  // The size limit makes ffmpeg stop early, so a short result is incomplete.
  if (bytes > outputLimit || rendered !== frames) {
    throw new InvalidRequest(413, 'The edited video could not fit within ' + (outputLimit / 1024 ** 2) + ' MiB.');
  }
  return {
    video: await readFile(path), seconds: frames / fps, takeSeconds: take.frames / fps,
    start: from / fps, end: to / fps
  };
}

function toRequestError(error) {
  if (error instanceof InvalidRequest) return error;
  if (error.code === 'ENOENT' && error.syscall?.startsWith('spawn')) {
    return new InvalidRequest(503, 'Install ffmpeg to edit videos.');
  }
  if (error.killed) return new InvalidRequest(504, 'Editing this video took too long.');
  if (error.cmd) return new InvalidRequest(422, 'A video could not be read or edited.');
  return new InvalidRequest(500, 'The video could not be edited.');
}

// Videos exist only in a private temporary folder while a job runs.
export function createSplice({ publicHost } = {}) {
  const recent = [];
  let busy = false;
  return async (req, res, next) => {
    if (req.url.split('?')[0] !== '/api/splice') return next();
    res.removeHeader('Access-Control-Allow-Origin');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const { headers, method } = req;
    try {
      const origin = trustedOrigin(req, publicHost);
      if (!origin) throw new InvalidRequest(403, 'Untrusted host.');
      if (method !== 'POST') throw new InvalidRequest(405, 'Method not allowed.');
      if (headers.origin !== origin || (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) {
        throw new InvalidRequest(403, 'A same-origin request is required.');
      }
      if (headers['x-manuscript-edit'] !== '1') throw new InvalidRequest(403, 'An edit request is required.');
      if (publicHost && headers['x-edit-consent'] !== 'yes') throw new InvalidRequest(403, 'Permission to process both videos is required.');
      const cut = readHeaders(headers, !!publicHost);
      if (busy) throw new InvalidRequest(429, 'Please wait for the current edit to finish.');
      if (publicHost) {
        const now = Date.now();
        while (recent[0] <= now - 60_000) recent.shift();
        if (recent.length >= 6) throw new InvalidRequest(429, 'Please wait a minute before editing again.');
        recent.push(now);
      }
      busy = true;
      const controller = new AbortController();
      const abort = () => controller.abort();
      res.once('close', abort);
      let dir;
      let result;
      try {
        dir = await mkdtemp(join(tmpdir(), 'manuscript-splice-'));
        await saveInputs(req, dir, cut.sourceBytes);
        const { signal } = controller;
        signal.throwIfAborted();
        result = await render(cut, { cwd: dir, signal, hosted: !!publicHost });
      } finally {
        res.off('close', abort);
        try {
          if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
        } finally {
          busy = false;
        }
      }
      if (res.destroyed) return;
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': result.video.length,
        'x-video-duration': String(result.seconds),
        'x-take-duration': String(result.takeSeconds),
        'x-cut-start': String(result.start),
        'x-cut-end': String(result.end)
      });
      res.end(result.video);
    } catch (error) {
      req.resume();
      const { status, message } = toRequestError(error);
      json(res, status, { error: message });
    }
  };
}

// Validate duration before spending translation credits, independently of browser metadata.
export async function verifyShortVideo(blob, signal) {
  const cwd = await mkdtemp(join(tmpdir(), 'manuscript-check-'));
  try {
    await writeFile(join(cwd, 'clip.bin'), Buffer.from(await blob.arrayBuffer()), { mode: 0o600 });
    await inspect('clip.bin', { cwd, signal, hosted: true });
    return true;
  } catch {
    return false;
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}

// Prepare only the fixed practice edit at packaging time. No browser media is involved.
export async function renderPractice(folder, cut) {
  const cwd = await mkdtemp(join(tmpdir(), 'manuscript-practice-'));
  try {
    await copyFile(join(folder, 'original.mp4'), join(cwd, 'base.bin'));
    await copyFile(join(folder, 'retake.mp4'), join(cwd, 'take.bin'));
    return await render(cut, { cwd });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

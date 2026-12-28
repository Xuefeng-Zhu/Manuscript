import { timingSafeEqual } from 'node:crypto';
import { verifyShortVideo } from './splice.mjs';
import { trustedOrigin } from './access.mjs';
import { SignSpeakError, timedSegments } from './signspeak.mjs';

const maxVideoBytes = 32 * 1024 * 1024;
const videoTypes = ['video/mp4', 'video/webm', 'video/quicktime'];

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

async function readInput(req) {
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (!videoTypes.includes(type)) throw new InvalidRequest(415, 'Choose an MP4, MOV or WebM video.');
  const limit = maxVideoBytes;
  const tooLarge = new InvalidRequest(413, 'Choose a video up to 32 MiB.');
  if (Number(req.headers['content-length']) > limit) throw tooLarge;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw tooLarge;
    chunks.push(chunk);
  }
  if (!size) throw new InvalidRequest(400, 'Choose a non-empty video.');
  return new Blob(chunks, { type });
}

// Only keep bounded rate-limit counters. No video or translation store.
export function createAPI({ provider = null, publicHost, accessCode } = {}) {
  if (publicHost && !/^[a-f0-9]{32,64}$/.test(accessCode ?? '')) provider = null;
  const recent = [];
  let pending = 0;
  return async (req, res, next) => {
    const path = req.url.split('?')[0];
    if (path !== '/api' && !path.startsWith('/api/')) return next();
    res.removeHeader('Access-Control-Allow-Origin');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const { headers, method } = req;
    try {
      const origin = trustedOrigin(req, publicHost);
      if (!origin) throw new InvalidRequest(403, 'Untrusted host.');
      if (method === 'GET' && path === '/api/status') return json(res, 200, { live: !!provider });
      if (path !== '/api/recognize') throw new InvalidRequest(404, 'Unknown API endpoint.');
      if (method !== 'POST') throw new InvalidRequest(405, 'Method not allowed.');
      if (headers.origin !== origin || (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) {
        throw new InvalidRequest(403, 'A same-origin request is required.');
      }
      if (headers['x-asl-consent'] !== 'yes') throw new InvalidRequest(403, 'Consent is required for Sign-Speak.');
      if (!provider) throw new InvalidRequest(503, 'Sign-Speak is not configured.');
      if (publicHost) {
        const code = Buffer.from(headers['x-manuscript-access'] || '');
        const expected = Buffer.from(accessCode);
        if (code.length !== expected.length || !timingSafeEqual(code, expected)) {
          throw new InvalidRequest(403, 'Enter a valid reviewer access code to translate.');
        }
      }
      const now = Date.now();
      while (recent[0] <= now - 60_000) recent.shift();
      if (pending >= (publicHost ? 1 : 2) || recent.length >= (publicHost ? 2 : 12)) throw new InvalidRequest(429, 'Please wait before trying again.');
      recent.push(now);
      pending++;
      const controller = new AbortController();
      const abort = () => controller.abort();
      res.once('close', abort);
      try {
        const input = await readInput(req);
        const { signal } = controller;
        signal.throwIfAborted();
        if (publicHost && !(await verifyShortVideo(input, signal))) {
          throw new InvalidRequest(422, 'Choose a readable video up to 90 seconds and 1080p.');
        }
        const { text, segments, model, seconds, confidence } = await provider.recognize(input, { signal });
        return json(res, 200, { text, segments: timedSegments(segments), model, seconds, confidence });
      } finally {
        res.off('close', abort);
        pending--;
      }
    } catch (error) {
      req.resume();
      if (error instanceof InvalidRequest || error instanceof SignSpeakError) {
        return json(res, error.status, { error: error.message });
      }
      json(res, 502, { error: 'Sign-Speak could not complete this request.' });
    }
  };
}

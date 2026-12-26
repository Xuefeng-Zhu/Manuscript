import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

// Only these local messages are safe to forward. Provider responses can include user input.
export class SignSpeakError extends Error {}

// Only forward measurements. No raw job, request identifier, file URL or API key.
export function measurements(job) {
  if (typeof job?.model !== 'string' || !/^[a-z0-9_.-]{1,100}$/i.test(job.model)) return {};
  const seconds = job.usage?.input_seconds;
  return {
    model: job.model,
    seconds: Number.isFinite(seconds) && seconds >= 0 ? seconds : null,
    confidence: Number.isFinite(job.confidence) && job.confidence >= 0 && job.confidence <= 1
      ? job.confidence : null,
  };
}

function failure(code, message, status = 502) {
  return Object.assign(new SignSpeakError(message), { name: 'SignSpeakError', code, status });
}

// https://docs.sign-speak.com/api-reference/sign/get-a-sign-translation
// Segment.start and .end are already seconds from the start of the input.
// Keep partial timing coverage as-is. Never estimate timestamps from word counts.
export function timedSegments(segments) {
  if (!Array.isArray(segments)) return [];
  return segments
    .filter(span => Number.isFinite(span?.start) && span.start >= 0
      && Number.isFinite(span.end) && span.end > span.start
      && typeof span.text === 'string' && span.text.trim())
    .map(({ start, end, text }) => ({ start, end, text: text.trim() }));
}

function resource(collection, id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw failure('invalid_response', 'Sign-Speak returned an invalid resource ID.');
  }
  return `${collection}/${id}`;
}

// https://docs.sign-speak.com/guides/jobs
// The adapter has no storage and never reads credentials from the environment.
export function createSignSpeak({
  apiKey,
  fetchImpl = fetch,
  baseUrl = 'https://api.sign-speak.com/v1',
  pollMs = 1000,
  // Includes the video transfer. A 19.9 MB clip took over 90 s end to end.
  timeoutMs = 240_000,
  recognitionModel = 'iris.5.gaze',
} = {}) {
  if (!apiKey?.trim()) throw failure('not_configured', 'Sign-Speak is not configured.', 503);
  const root = baseUrl.replace(/\/+$/, '');

  async function request(path, signal, { method = 'GET', body, jobKey } = {}) {
    const headers = { Authorization: `Bearer ${apiKey.trim()}` };
    if (jobKey) {
      headers['Content-Type'] = 'application/json';
      headers['Idempotency-Key'] = jobKey;
    }
    // File uploads have no idempotency guarantee. A blind retry could leave an orphan.
    const retries = body instanceof FormData ? 0 : 2;
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      let response;
      try {
        response = await fetchImpl(root + path, { method, headers, body, signal, redirect: 'error' });
      } catch {
        signal.throwIfAborted();
        if (attempt >= retries) throw failure('network', 'Could not reach Sign-Speak.', 503);
      }
      if (response?.ok) {
        if (method === 'DELETE' || path.endsWith('/cancel')) {
          await response.body?.cancel();
          return;
        }
        const data = await response.json().catch(() => null);
        if (!data || typeof data !== 'object') {
          throw failure('invalid_response', 'Sign-Speak returned an invalid response.');
        }
        return data;
      }

      const status = response?.status;
      if (status === 429) {
        const details = await response.json().catch(() => null);
        if (details?.error?.code === 'quota_exceeded') {
          throw failure('quota', 'The Sign-Speak usage limit has been reached. Review on this device.', 429);
        }
      } else {
        await response?.body?.cancel();
      }
      if (method === 'DELETE' && status === 404) return; // Rejected files can be gone already.
      if (response && (attempt >= retries || ![408, 429, 500, 502, 503, 504].includes(status))) {
        if (status === 429) throw failure('rate_limited', 'Sign-Speak is busy. Try again later.', 429);
        if (status === 402) throw failure('credits', 'Sign-Speak has no available credits. Review on this device.', 503);
        if (status === 413) throw failure('too_large', 'The video is too large.', 413);
        throw failure('provider_error', `Sign-Speak request failed (HTTP ${status}).`);
      }
      const retryAfterMs = Number(response?.headers?.get('retry-after')) * 1000 || 0;
      await wait(Math.max(300 * 2 ** attempt, retryAfterMs), undefined, { signal });
    }
  }

  // Cleanup must outlive the caller's abort, but cannot delay an error indefinitely.
  async function cleanup(path, method) {
    try {
      await request(path, AbortSignal.timeout(5000), { method });
    } catch {
      console.warn(`Sign-Speak ${method === 'DELETE' ? 'upload deletion' : 'job cancellation'} could not be confirmed.`);
    }
  }

  async function poll(path, signal) {
    await wait(pollMs, undefined, { signal });
    return request(path, signal);
  }

  async function runJob(collection, input, signal) {
    let job = await request(collection, signal, {
      method: 'POST', body: JSON.stringify(input), jobKey: randomUUID(),
    });
    const path = resource(collection, job.id);
    try {
      while (job.status === 'queued' || job.status === 'in_progress') {
        job = await poll(path, signal);
      }
      if (job.status === 'completed') return job;
      if (job.status === 'failed') throw failure('job_failed', 'Sign-Speak could not process this input.');
      if (job.status === 'canceled') throw failure('job_canceled', 'Sign-Speak canceled this job.');
      throw failure('invalid_response', 'Sign-Speak returned an unknown job status.');
    } finally {
      if (!['completed', 'failed', 'canceled'].includes(job.status)) await cleanup(path + '/cancel', 'POST');
    }
  }

  async function withDeadline(signal, operation) {
    const timer = AbortSignal.timeout(timeoutMs);
    const limit = signal ? AbortSignal.any([signal, timer]) : timer;
    try {
      const result = await operation(limit);
      limit.throwIfAborted();
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (timer.aborted) throw failure('timeout', 'Sign-Speak took too long to respond.', 504);
      throw error;
    }
  }

  return {
    async recognize(blob, { signal } = {}) {
      if (!(blob instanceof Blob) || !blob.size || (blob.type && !blob.type.startsWith('video/'))) {
        throw failure('invalid_video', 'Select a non-empty video.', 400);
      }
      return withDeadline(signal, async (limit) => {
        const form = new FormData();
        form.append('purpose', 'input'); // The API requires this field before file.
        const ext = { 'video/webm': 'webm', 'video/quicktime': 'mov' }[blob.type.split(';')[0]] ?? 'mp4';
        form.append('file', blob, 'recording.' + ext);
        const file = await request('/files', limit, { method: 'POST', body: form });
        const path = resource('/files', file.id);
        try {
          let checked = file;
          while (checked.status === 'processing') checked = await poll(path, limit);
          if (checked.status !== 'ready') throw failure('unsupported_video', 'Sign-Speak could not read this video.', 422);
          if (checked.duration_sec > 90) throw failure('too_long', 'Choose a clip up to 90 seconds long.', 422);
          // Never give the recognizer the expected answer as a hint.
          const job = await runJob('/sign/translations', {
            model: recognitionModel, input: { file_id: file.id },
          }, limit);
          if (typeof job.text !== 'string' || !job.text.trim()) {
            throw failure('no_signing', 'No signing was recognized. Please try again.', 422);
          }
          return { text: job.text.trim(), segments: timedSegments(job.segments), ...measurements(job) };
        } finally {
          await cleanup(path, 'DELETE');
        }
      });
    },
  };
}

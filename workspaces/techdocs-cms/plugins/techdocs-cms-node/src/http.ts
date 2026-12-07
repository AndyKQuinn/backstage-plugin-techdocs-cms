/*
 * Copyright 2026 The Backstage Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * An error from an SCM HTTP call. Its message and fields never contain
 * credentials.
 *
 * @public
 */
export class ScmHttpError extends Error {
  readonly name = 'ScmHttpError';
  constructor(
    readonly status: number,
    readonly method: string,
    readonly url: string,
    readonly body: string,
  ) {
    super(`${method} ${url} failed with ${status}: ${body.slice(0, 300)}`);
  }
}

const SECRET_PARAMS = /([?&](?:private_token|access_token|token)=)[^&]*/gi;

/**
 * Removes credentials from a URL or message.
 *
 * @public
 */
export function redactSecrets(text: string, secrets: string[] = []): string {
  let out = text.replace(SECRET_PARAMS, '$1[redacted]');
  for (const secret of secrets) {
    if (secret && secret.length >= 4)
      out = out.split(secret).join('[redacted]');
  }
  return out;
}

/**
 * Options for {@link createScmFetch}.
 *
 * @public
 */
export interface ScmFetchOptions {
  /** Most concurrent requests per host. Default 4. */
  maxConcurrencyPerHost?: number;
  /** Retries for rate-limit and 5xx responses. Default 3. */
  maxRetries?: number;
  /** Base delay for exponential backoff in ms. Default 1000. */
  baseDelayMs?: number;
  /** Entries kept in the ETag cache. Default 500. */
  etagCacheSize?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * A fetch for SCM APIs. Call with the request's auth headers; they are never
 * logged or included in errors.
 *
 * @public
 */
export type ScmFetch = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    /** Use the ETag cache for this GET. Only for responses safe to share. */
    cache?: boolean;
  },
) => Promise<{ status: number; headers: Headers; text: string }>;

class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  constructor(private readonly max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>(resolve => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

/** GitLab sends `ratelimit-*` headers, GitHub `x-ratelimit-*`. */
const rateLimitRemaining = (headers: Headers) =>
  headers.get('ratelimit-remaining') ?? headers.get('x-ratelimit-remaining');

function retryAfterMs(headers: Headers, now: number): number | undefined {
  const value = headers.get('retry-after');
  if (value) {
    const secs = Number(value);
    if (!Number.isNaN(secs)) return secs * 1000;
    const date = Date.parse(value);
    if (!Number.isNaN(date)) return Math.max(0, date - now);
  }
  const reset =
    headers.get('ratelimit-reset') ?? headers.get('x-ratelimit-reset');
  if (reset && rateLimitRemaining(headers) === '0') {
    const resetSecs = Number(reset);
    if (!Number.isNaN(resetSecs)) return Math.max(0, resetSecs * 1000 - now);
  }
  return undefined;
}

/**
 * Creates a fetch for SCM APIs with per-host concurrency limits, backoff on
 * rate limits (honouring `Retry-After`, pausing the whole host), an optional
 * ETag cache, and errors that never contain credentials.
 *
 * @public
 */
export function createScmFetch(options: ScmFetchOptions = {}): ScmFetch {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelay = options.baseDelayMs ?? 1000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const now = options.now ?? Date.now;
  const cacheSize = options.etagCacheSize ?? 500;

  const semaphores = new Map<string, Semaphore>();
  const pausedUntil = new Map<string, number>();
  const etags = new Map<string, { etag: string; text: string }>();

  return async (url, init = {}) => {
    const host = new URL(url).host;
    let sem = semaphores.get(host);
    if (!sem) {
      sem = new Semaphore(options.maxConcurrencyPerHost ?? 4);
      semaphores.set(host, sem);
    }
    const method = init.method ?? 'GET';
    const headers: Record<string, string> = { ...init.headers };
    const secrets = Object.values(headers).map(v =>
      v.replace(/^Bearer\s+/i, ''),
    );
    const cacheKey = init.cache && method === 'GET' ? url : undefined;
    const cached = cacheKey ? etags.get(cacheKey) : undefined;
    if (cached) headers['If-None-Match'] = cached.etag;

    for (let attempt = 0; ; attempt++) {
      const wait = (pausedUntil.get(host) ?? 0) - now();
      if (wait > 0) await sleep(wait);

      let res: Response;
      try {
        res = await sem.run(() =>
          fetchImpl(url, { method, headers, body: init.body }),
        );
      } catch (e) {
        throw new Error(
          redactSecrets(
            `${method} ${url} failed: ${(e as Error).message}`,
            secrets,
          ),
        );
      }

      if (res.status === 304 && cached) {
        return { status: 200, headers: res.headers, text: cached.text };
      }

      const limited =
        res.status === 429 ||
        (res.status === 403 && rateLimitRemaining(res.headers) === '0');
      if ((limited || res.status >= 500) && attempt < maxRetries) {
        const delay =
          retryAfterMs(res.headers, now()) ?? baseDelay * 2 ** attempt;
        if (limited) pausedUntil.set(host, now() + delay);
        else await sleep(delay);
        continue;
      }

      const text = await res.text();
      if (res.status >= 400) {
        throw new ScmHttpError(
          res.status,
          method,
          redactSecrets(url, secrets),
          redactSecrets(text, secrets),
        );
      }
      const etag = res.headers.get('etag');
      if (cacheKey && etag) {
        if (etags.size >= cacheSize) etags.delete(etags.keys().next().value!);
        etags.set(cacheKey, { etag, text });
      }
      return { status: res.status, headers: res.headers, text };
    }
  };
}

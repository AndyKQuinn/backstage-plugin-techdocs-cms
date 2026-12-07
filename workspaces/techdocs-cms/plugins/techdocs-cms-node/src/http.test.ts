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
import { createScmFetch, redactSecrets, ScmHttpError } from './http';

const res = (status: number, body = '', headers: Record<string, string> = {}) =>
  new Response(status === 304 ? null : body, { status, headers });

describe('createScmFetch', () => {
  it('waits for Retry-After before retrying a 429', async () => {
    const sleeps: number[] = [];
    let clock = 0;
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(res(429, '', { 'retry-after': '30' }))
      .mockResolvedValueOnce(res(200, 'ok'));
    const f = createScmFetch({
      fetchImpl,
      now: () => clock,
      sleep: async ms => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    const out = await f('https://gitlab.example.com/api/v4/projects');
    expect(out.text).toBe('ok');
    expect(sleeps[0]).toBeGreaterThanOrEqual(30000);
  });

  it('pauses only the rate-limited host', async () => {
    let clock = 0;
    const calls: string[] = [];
    const fetchImpl = jest.fn(async (url: string) => {
      calls.push(new URL(url).host);
      if (url.includes('a.example') && calls.length === 1) {
        return res(429, '', { 'retry-after': '10' });
      }
      return res(200, 'ok');
    });
    const f = createScmFetch({
      fetchImpl: fetchImpl as any,
      now: () => clock,
      sleep: async ms => {
        clock += ms;
      },
    });
    await f('https://a.example/x');
    const before = clock;
    await f('https://b.example/x');
    expect(clock).toBe(before);
  });

  it('serves 304 responses from the ETag cache', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(res(200, 'body', { etag: '"v1"' }))
      .mockResolvedValueOnce(res(304));
    const f = createScmFetch({ fetchImpl });
    await f('https://h/x', { cache: true });
    const second = await f('https://h/x', { cache: true });
    expect(second.text).toBe('body');
    expect(fetchImpl.mock.calls[1][1].headers['If-None-Match']).toBe('"v1"');
  });

  it('never puts tokens in errors', async () => {
    const token = 'glpat-SECRET-123456';
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(res(401, `bad token ${token}`));
    const f = createScmFetch({ fetchImpl });
    const err = await f(`https://h/x?private_token=${token}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(e => e);
    expect(err).toBeInstanceOf(ScmHttpError);
    expect(err.message).not.toContain(token);
    expect(JSON.stringify(err)).not.toContain(token);
    expect(err.status).toBe(401);
  });

  it('limits concurrency per host', async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = jest.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, 5));
      active--;
      return res(200, 'ok');
    });
    const f = createScmFetch({
      fetchImpl: fetchImpl as any,
      maxConcurrencyPerHost: 2,
    });
    await Promise.all(Array.from({ length: 6 }, () => f('https://h/x')));
    expect(peak).toBe(2);
  });
});

describe('redactSecrets', () => {
  it('removes token params and known secrets', () => {
    expect(redactSecrets('https://h/x?a=1&private_token=abc', [])).toBe(
      'https://h/x?a=1&private_token=[redacted]',
    );
    expect(redactSecrets('value abcdef here', ['abcdef'])).toBe(
      'value [redacted] here',
    );
  });
});

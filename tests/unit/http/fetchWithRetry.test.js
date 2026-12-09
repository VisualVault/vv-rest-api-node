import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWithRetry } from '../../../lib/http/fetchWithRetry.js';

const URL_UNDER_TEST = 'https://vv.example.test/api/v1/cust/db/things';

/**
 * Builds the error native fetch() rejects with when no HTTP response comes back.
 * @param {string} code - The system error code, for example 'ECONNRESET'.
 * @returns {TypeError} A `TypeError('fetch failed')` with the system error on `cause`.
 */
function connectionError(code) {
    const cause = new Error(`read ${code}`);
    cause.code = code;
    return new TypeError('fetch failed', { cause });
}

/**
 * Stubs global fetch to fail once with `code`, then answer 200.
 * @param {string} code - The system error code of the first attempt.
 * @returns {import('vitest').Mock} The stubbed fetch.
 */
function stubFetchFailingOnce(code) {
    const fetch = vi.fn()
        .mockRejectedValueOnce(connectionError(code))
        .mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

/**
 * Runs every faked timer, then returns how `promise` settled.
 * @param {Promise} promise - The call under test.
 * @returns {Promise<{value: *, error: *}>} `{ value }` when it resolves, `{ error }` when it rejects. Never rejects.
 */
async function settle(promise) {
    const result = promise.then(value => ({ value }), error => ({ error }));
    await vi.runAllTimersAsync();
    return result;
}

describe('fetchWithRetry', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('retries a POST after a reset connection when the caller allows unsafe retries', async () => {
        const fetch = stubFetchFailingOnce('ECONNRESET');

        const { value, error } = await settle(fetchWithRetry(URL_UNDER_TEST, { method: 'POST' }, { retryUnsafe: true }));

        expect(error).toBeUndefined();
        expect(value.status).toBe(200);
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('retries an idempotent method after a reset connection whatever its letter case', async () => {
        const fetch = stubFetchFailingOnce('ECONNRESET');

        const { error } = await settle(fetchWithRetry(URL_UNDER_TEST, { method: 'delete' }));

        expect(error).toBeUndefined();
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('retries a request with no method after a reset connection, as fetch sends it as a GET', async () => {
        const fetch = stubFetchFailingOnce('ECONNRESET');

        const { error } = await settle(fetchWithRetry(URL_UNDER_TEST, {}));

        expect(error).toBeUndefined();
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('sends a PUT once and rejects after a reset connection, as some PUT routes create a new revision', async () => {
        const fetch = stubFetchFailingOnce('ECONNRESET');

        const { error } = await settle(fetchWithRetry(URL_UNDER_TEST, { method: 'PUT' }));

        expect(error.cause.code).toBe('ECONNRESET');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each(['UND_ERR_CONNECT_TIMEOUT', 'ENETUNREACH'])('retries a POST after %s, as the request was not sent', async (code) => {
        const fetch = stubFetchFailingOnce(code);

        const { error } = await settle(fetchWithRetry(URL_UNDER_TEST, { method: 'POST' }));

        expect(error).toBeUndefined();
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('sends a POST once and rejects when no response headers come in time, even when the caller allows unsafe retries', async () => {
        const fetch = stubFetchFailingOnce('UND_ERR_HEADERS_TIMEOUT');

        const { error } = await settle(fetchWithRetry(URL_UNDER_TEST, { method: 'POST' }, { retryUnsafe: true }));

        expect(error.cause.code).toBe('UND_ERR_HEADERS_TIMEOUT');
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});

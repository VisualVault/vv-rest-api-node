import createDebug from 'debug';

const debug = createDebug('visualvault:http');

const NOT_SENT_CODES = new Set([
    'ECONNREFUSED',
    'ENOTFOUND',
    'EHOSTUNREACH',
    'ENETUNREACH',
    'EAI_AGAIN',
    'UND_ERR_CONNECT_TIMEOUT',
]);
const MAYBE_SENT_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ESOCKETTIMEDOUT']);
// No PUT: some VV PUT routes write again on every call, such as formInstances.postFormRevision and users.resetPassword.
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'DELETE']);
const MAX_RETRIES = 3;
const RETRY_DELAY_STEP_MS = 250;

/**
 * Gets the system error code of a connection failure.
 * @param {*} error - The value fetch() rejected with.
 * @returns {string|undefined} The code from the error or its `cause`, or undefined when neither has one.
 */
function connectionErrorCode(error) {
    return error?.code ?? error?.cause?.code;
}

/**
 * Calls fetch() and retries when no HTTP response comes back.
 *
 * Retries up to 3 times, waiting 250 ms times the attempt number. Every method is retried on `ECONNREFUSED`, `ENOTFOUND`,
 * `EAI_AGAIN`, `EHOSTUNREACH`, `ENETUNREACH` and `UND_ERR_CONNECT_TIMEOUT`: the request was not sent. Only `GET`, `HEAD`,
 * `OPTIONS` and `DELETE` are retried on `ECONNRESET`, `ETIMEDOUT` and `ESOCKETTIMEDOUT`: the server can already have the request.
 * @param {string} url - The request URL.
 * @param {RequestInit} init - The fetch() options. The body must be reusable (not a stream). A missing `method` is `GET`.
 * @param {object} [options]
 * @param {boolean} [options.retryUnsafe=false] - Retry `ECONNRESET`, `ETIMEDOUT` and `ESOCKETTIMEDOUT` for any method.
 *   Pass it only for a request that does no harm when the server gets it twice.
 * @returns {Promise<Response>} The first HTTP response, whatever its status.
 * @throws {Error} The last connection error when no retry is allowed or every attempt fails, or any other
 *   fetch() error at once, including a headers or body timeout (`UND_ERR_HEADERS_TIMEOUT`, `UND_ERR_BODY_TIMEOUT`).
 */
export async function fetchWithRetry(url, init, { retryUnsafe = false } = {}) {
    const retryMaybeSent = retryUnsafe || IDEMPOTENT_METHODS.has((init?.method ?? 'GET').toUpperCase());

    for (let attempt = 1; ; attempt++) {
        try {
            return await fetch(url, init);
        } catch (error) {
            const code = connectionErrorCode(error);
            const retryable = NOT_SENT_CODES.has(code) || (retryMaybeSent && MAYBE_SENT_CODES.has(code));
            if (!retryable || attempt > MAX_RETRIES) {
                throw error;
            }
            debug('Connection error (%s) calling %s - retrying, attempt %d of %d', code, url, attempt, MAX_RETRIES);
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_STEP_MS * attempt));
        }
    }
}

export default fetchWithRetry;

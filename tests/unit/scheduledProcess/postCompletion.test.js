import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Authorize } from '../../../lib/VVRestApi.js';

const VAULT_URL = 'https://vault.test';
const STUDIO_API_URL = 'https://studio.test';
const API_PATH = '/api/v1/cust/db';
const PROCESS_ID = '8d3c1f6e-process-id';

/**
 * Builds a fake VV server for global `fetch` that reports an enabled StudioApi. It records every request.
 * @returns {{ fetch: Function, requests: Array<object> }}
 */
function createFakeVvServer() {
    const requests = [];
    const json = (status, body) => new Response(JSON.stringify(body), { status });

    const fetch = async (input, init = {}) => {
        const url = new URL(input);
        const method = init.method || 'GET';
        requests.push({
            method,
            host: url.origin,
            path: url.pathname,
            query: Object.fromEntries(url.searchParams),
            body: init.body,
        });

        if (url.origin === VAULT_URL && url.pathname === '/OAuth/Token' && method === 'POST') {
            return json(200, { access_token: 'oauth-token', expires_in: 3600, refresh_token: 'refresh', token_type: 'Bearer' });
        }
        if (url.origin === VAULT_URL && url.pathname === `${API_PATH}/users/getjwt` && method === 'GET') {
            const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
            return json(200, { meta: { status: 200 }, data: { token: 'jwt-1', expires } });
        }
        if (url.origin === VAULT_URL && url.pathname === `${API_PATH}/configuration/studioapi`) {
            return json(200, { meta: { status: 200 }, data: { isEnabled: true, studioApiUrl: STUDIO_API_URL } });
        }
        if (url.origin === VAULT_URL && url.pathname.startsWith(`${API_PATH}/configuration/`)) {
            return json(200, { meta: { status: 200 }, data: null });
        }
        if (url.origin === VAULT_URL && url.pathname.startsWith(`${API_PATH}/scheduledProcess/`) && method === 'POST') {
            return json(200, { meta: { status: 200 }, data: 'vvcore-completion-recorded' });
        }
        return json(404, { meta: { status: 404, statusMsg: `No fake route for ${method} ${url}` } });
    };

    return { fetch, requests };
}

describe('scheduledProcess.postCompletion', () => {
    let server;

    beforeEach(() => {
        server = createFakeVvServer();
        vi.stubGlobal('fetch', server.fetch);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('posts the Completion to VVCore scheduledProcess even when StudioApi is enabled', async () => {
        const client = await new Authorize().getVaultApi(
            'client-id', 'client-secret', 'script.user', 'password', 'test-audience', VAULT_URL, 'cust', 'db');
        server.requests.length = 0;

        const response = await client.scheduledProcess.postCompletion(PROCESS_ID, 'complete', true, 'All done');

        expect(server.requests.map(({ method, host, path, query, body }) => ({ method, host, path, query, body }))).toEqual([
            {
                method: 'POST',
                host: VAULT_URL,
                path: `${API_PATH}/scheduledProcess/${PROCESS_ID}`,
                query: { action: 'complete', result: 'true', message: 'All done' },
                body: undefined,
            },
        ]);
        expect(JSON.parse(response).data).toBe('vvcore-completion-recorded');
    });
});

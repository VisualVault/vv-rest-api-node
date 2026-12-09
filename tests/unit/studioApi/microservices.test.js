import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Authorize } from '../../../lib/VVRestApi.js';

const VAULT_URL = 'https://vault.test';
const STUDIO_API_URL = 'https://studio.test';
const DOTNET_STUDIO_API_URL = 'https://dotnet-studio.test';
const API_PATH = '/api/v1/cust/db';
const AUDIENCE = 'test-audience';
const RUN_TOKEN = '8d3c1f6e-run-token';

/**
 * Builds a fake VV server for global `fetch` that records every request.
 * @param {object} [options]
 * @param {boolean} [options.studioApiDiscoverable] - Whether `/configuration/studioapi` returns a StudioApi.
 * @param {boolean} [options.studioApiEnabled] - The `isEnabled` flag of the discovered StudioApi.
 * @returns {{ fetch: Function, requests: Array<object>, issuedJwts: string[], jwtLifetimeMs: number }}
 *   Set `jwtLifetimeMs` to change the lifetime of JWTs issued from then on.
 */
function createFakeVvServer({ studioApiDiscoverable = true, studioApiEnabled = true } = {}) {
    const requests = [];
    const issuedJwts = [];
    let jwtCount = 0;
    const server = { requests, issuedJwts, jwtLifetimeMs: 60 * 60 * 1000 };

    const json = (status, body) => new Response(JSON.stringify(body), { status });

    const fetch = async (input, init = {}) => {
        const url = new URL(input);
        const method = init.method || 'GET';
        const headers = init.headers || {};
        requests.push({
            url,
            method,
            path: url.pathname,
            host: url.origin,
            query: Object.fromEntries(url.searchParams),
            body: init.body,
            authorization: headers.Authorization,
        });

        if (url.origin === VAULT_URL && url.pathname === '/OAuth/Token' && method === 'POST') {
            return json(200, { access_token: 'oauth-token', expires_in: 3600, refresh_token: 'refresh', token_type: 'Bearer' });
        }
        if (url.origin === VAULT_URL && url.pathname === `${API_PATH}/users/getjwt` && method === 'GET') {
            jwtCount += 1;
            issuedJwts.push(`jwt-${jwtCount}`);
            const expires = new Date(Date.now() + server.jwtLifetimeMs).toISOString();
            return json(200, { meta: { status: 200 }, data: { token: `jwt-${jwtCount}`, expires } });
        }
        if (url.origin === VAULT_URL && url.pathname === `${API_PATH}/configuration/studioapi`) {
            const data = studioApiDiscoverable ? { isEnabled: studioApiEnabled, studioApiUrl: STUDIO_API_URL } : null;
            return json(200, { meta: { status: 200 }, data });
        }
        if (url.origin === VAULT_URL && url.pathname.startsWith(`${API_PATH}/configuration/`)) {
            return json(200, { meta: { status: 200 }, data: null });
        }
        if (url.pathname.endsWith('/completion') && method === 'POST') {
            return json(200, { meta: { status: 200 }, data: `completion-recorded-by ${url.origin}` });
        }
        if (url.pathname.startsWith('/workflows/latest/published/') && method === 'GET') {
            return json(200, { meta: { status: 200 }, data: {} });
        }
        if (url.pathname === '/api/v1/Microservices/run' && method === 'POST') {
            return json(200, { meta: { status: 200 }, data: { ranOn: url.origin } });
        }
        return json(404, { meta: { status: 404, statusMsg: `No fake route for ${method} ${url}` } });
    };

    server.fetch = fetch;
    return server;
}

/**
 * Authenticates a client against the fake server the way a consumer does.
 * @returns {Promise<import('../../../lib/VVRestApi.js').VVClient>}
 */
function authenticate() {
    return new Authorize().getVaultApi('client-id', 'client-secret', 'script.user', 'password', AUDIENCE, VAULT_URL, 'cust', 'db');
}

describe('studioApi.microservices', () => {
    let server;

    beforeEach(() => {
        server = createFakeVvServer();
        vi.stubGlobal('fetch', server.fetch);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe('complete', () => {
        it('posts the Completion to the StudioApi route for the Run token, with the message in a JSON body', async () => {
            const client = await authenticate();
            server.requests.length = 0;

            await client.studioApi.microservices.complete(RUN_TOKEN, false, 'Failed step 3');

            const studioApiRequests = server.requests.filter((request) => request.host === STUDIO_API_URL);
            expect(studioApiRequests.map(({ method, path, query, body }) => ({ method, path, query, body }))).toEqual([
                {
                    method: 'POST',
                    path: `/api/v1/Microservices/runs/${RUN_TOKEN}/completion`,
                    query: { action: 'complete', result: 'false' },
                    body: '{"message":"Failed step 3"}',
                },
            ]);
        });

        it('posts only the action when no result or message is given', async () => {
            const client = await authenticate();
            server.requests.length = 0;

            await client.studioApi.microservices.complete(RUN_TOKEN);

            const completionRequest = server.requests.find((request) => request.host === STUDIO_API_URL);
            expect({ query: completionRequest.query, body: completionRequest.body }).toEqual({
                query: { action: 'complete' },
                body: undefined,
            });
        });

        it('sends no body when the message is empty', async () => {
            const client = await authenticate();
            server.requests.length = 0;

            await client.studioApi.microservices.complete(RUN_TOKEN, true, '');

            const completionRequest = server.requests.find((request) => request.host === STUDIO_API_URL);
            expect(completionRequest.body).toBeUndefined();
        });

        it('sends a result of 0 as the string "0"', async () => {
            const client = await authenticate();
            server.requests.length = 0;

            await client.studioApi.microservices.complete(RUN_TOKEN, 0);

            const completionRequest = server.requests.find((request) => request.host === STUDIO_API_URL);
            expect(completionRequest.query).toEqual({ action: 'complete', result: '0' });
        });
    });

    describe('run', () => {
        it('posts the legacy body to the StudioApi run route by name and returns the unparsed envelope', async () => {
            const client = await authenticate();
            server.requests.length = 0;
            const data = [{ name: 'Form ID', value: 'INV-0042' }];

            const response = await client.studioApi.microservices.run('Invoice Total', data, 'user-session-7');

            const studioApiRequests = server.requests.filter((request) => request.host === STUDIO_API_URL);
            expect(studioApiRequests.map(({ method, path, query, body }) => ({ method, path, query, body }))).toEqual([
                {
                    method: 'POST',
                    path: '/api/v1/Microservices/run',
                    query: { name: 'Invoice Total', usId: 'user-session-7' },
                    body: '[{"name":"Form ID","value":"INV-0042"}]',
                },
            ]);
            expect(response).toBe(JSON.stringify({ meta: { status: 200 }, data: { ranOn: STUDIO_API_URL } }));
        });

        it('uses the JWT that VVCore issued in place of one that has expired', async () => {
            server.jwtLifetimeMs = 10 * 1000;
            const client = await authenticate();
            server.requests.length = 0;
            server.issuedJwts.length = 0;

            await client.studioApi.microservices.run('Invoice Total', {});

            const runRequest = server.requests.find((request) => request.host === STUDIO_API_URL);
            expect(server.issuedJwts).toHaveLength(1);
            expect(runRequest.authorization).toBe(`Bearer ${server.issuedJwts[0]}`);
        });

        it('reuses the JWT of the StudioApi session while it is still valid', async () => {
            const client = await authenticate();
            server.requests.length = 0;
            server.issuedJwts.length = 0;

            await client.studioApi.microservices.run('Invoice Total', {});
            await client.studioApi.microservices.complete(RUN_TOKEN, true);

            expect(server.issuedJwts).toHaveLength(0);
        });

        it('sends only the name in the query string when no usId is given', async () => {
            const client = await authenticate();
            server.requests.length = 0;

            await client.studioApi.microservices.run('Invoice Total', {});

            const runRequest = server.requests.find((request) => request.host === STUDIO_API_URL);
            expect(runRequest.query).toEqual({ name: 'Invoice Total' });
        });
    });

    describe('useBaseUrl', () => {
        it('sends Completions to the given host', async () => {
            const client = await authenticate();
            client.studioApi.microservices.useBaseUrl(DOTNET_STUDIO_API_URL);
            server.requests.length = 0;

            const response = await client.studioApi.microservices.complete(RUN_TOKEN, true, 'done');

            const completionRequest = server.requests.find((request) => request.path.endsWith('/completion'));
            expect(completionRequest.host).toBe(DOTNET_STUDIO_API_URL);
            expect(completionRequest.path).toBe(`/api/v1/Microservices/runs/${RUN_TOKEN}/completion`);
            expect(JSON.parse(response).data).toBe(`completion-recorded-by ${DOTNET_STUDIO_API_URL}`);
        });

        it('sends runs to the given host, with a trailing slash in the URL', async () => {
            const client = await authenticate();
            client.studioApi.microservices.useBaseUrl(`${DOTNET_STUDIO_API_URL}/`);
            server.requests.length = 0;

            const response = await client.studioApi.microservices.run('Invoice Total', {});

            const runRequest = server.requests.find((request) => request.path.endsWith('/run'));
            expect(runRequest.host).toBe(DOTNET_STUDIO_API_URL);
            expect(runRequest.path).toBe('/api/v1/Microservices/run');
            expect(JSON.parse(response).data.ranOn).toBe(DOTNET_STUDIO_API_URL);
        });

        it('leaves the workflow manager on studioApiUrl', async () => {
            const client = await authenticate();
            client.studioApi.microservices.useBaseUrl(DOTNET_STUDIO_API_URL);
            server.requests.length = 0;

            await client.studioApi.workflow.getWorkflow('workflow-1');

            expect(server.requests.map(({ host, path }) => ({ host, path }))).toEqual([
                { host: STUDIO_API_URL, path: '/workflows/latest/published/workflow-1' },
            ]);
        });

        it('goes back to studioApiUrl when given null', async () => {
            const client = await authenticate();
            client.studioApi.microservices.useBaseUrl(DOTNET_STUDIO_API_URL);
            client.studioApi.microservices.useBaseUrl(null);
            server.requests.length = 0;

            await client.studioApi.microservices.complete(RUN_TOKEN, true, 'done');

            const completionRequest = server.requests.find((request) => request.path.endsWith('/completion'));
            expect(completionRequest.host).toBe(STUDIO_API_URL);
        });
    });

    describe('availability', () => {
        it('is missing when VVCore reports StudioApi disabled', async () => {
            server = createFakeVvServer({ studioApiEnabled: false });
            vi.stubGlobal('fetch', server.fetch);

            const client = await authenticate();

            expect(client.studioApi.isEnabled).toBe(false);
            expect(client.studioApi.microservices).toBeUndefined();
        });

        it('has a null studioApi when VVCore reports no StudioApi', async () => {
            server = createFakeVvServer({ studioApiDiscoverable: false });
            vi.stubGlobal('fetch', server.fetch);

            const client = await authenticate();

            expect(client.studioApi).toBeNull();
        });
    });
});

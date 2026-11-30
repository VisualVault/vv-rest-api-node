import createDebug from 'debug';

const debug = createDebug('visualvault:api');

/**
 * Gets a JWT for the script user from VVCore.
 * @typedef {(audience: string) => Promise<{ token: string, expires: string }>} GetUserJwt
 */

/**
 * Runs Microservices and reports the Completion of scheduled Runs through the StudioApi.
 *
 * Each request first gets a fresh JWT for the script user from VVCore. It rejects without calling StudioApi when
 * that JWT expires within 30 seconds.
 */
export class ScriptManager {
    /**
     * @param {object} httpHelper - The HTTP helper of the StudioApi session.
     * @param {GetUserJwt} getUserJwt - Gets a JWT for the script user from VVCore.
     */
    constructor(httpHelper, getUserJwt){
        this._httpHelper = httpHelper;
        /** @private @type {GetUserJwt} */
        this._getUserJwt = getUserJwt;
        /** @private @type {string|null} */
        this._baseUrl = null;
    }

    /**
     * Sends the requests of this manager to another StudioApi host.
     *
     * Use it to reach the .NET StudioApi, which serves the Microservices routes, while `studioApiUrl` names the
     * Lambda StudioApi, which has none. The other `studioApi` managers keep `studioApiUrl`.
     * @param {string|null} url - The base URL of the StudioApi host, for example `https://studioapi.example.com`.
     *   `null` or an empty string goes back to `studioApiUrl`.
     * @returns {void}
     */
    useBaseUrl(url){
        this._baseUrl = url ? url.replace(/\/+$/, '') : null;
    }

    /**
     * Runs an On demand Microservice by name and waits for its result.
     * @param {string} name - The name of the Microservice in the caller's Database.
     * @param {object} data - The request body that the script receives, in the same shape as for
     *   `scripts.runWebService`.
     * @param {string} [usId] - The ID of the user to run the script on behalf of, passed to StudioApi unchanged.
     *   Not sent when omitted or `null`.
     * @returns {Promise<string>} JSON string with the `{ meta, data }` envelope of the script result.
     * @throws {Error} VVCore gives no JWT that is valid for more than 30 seconds, or the StudioApi request fails.
     */
    async run(name, data, usId){
        await this.__useFreshJwt();

        const url = this.__getUrl(this._httpHelper._config.ResourceUri.StudioApi.MicroserviceRun);
        const opts = { method: 'POST' };
        const params = { name };

        if (usId !== undefined && usId !== null) {
            params.usId = usId;
        }

        return this._httpHelper.doVvClientRequest(url, opts, params, data);
    }

    /**
     * Posts the Completion of a scheduled Run to StudioApi.
     * @param {string} runToken - The Run token that the scheduled Run received.
     * @param {boolean|string} result - The Run result. Omitted when `null` or an empty string.
     * @param {string} [message] - A message that describes the result. Omitted when empty.
     * @returns {Promise<string>} JSON string from StudioApi.
     * @throws {Error} VVCore gives no JWT that is valid for more than 30 seconds, or the StudioApi request fails.
     */
    async complete(runToken, result, message){
        await this.__useFreshJwt();

        const resourceUri = this._httpHelper._config.ResourceUri.StudioApi.ScheduledRunCompletion
            .replace('{runToken}', encodeURIComponent(runToken));
        const url = this.__getUrl(resourceUri);
        const opts = { method: 'POST' };
        const params = { action: 'complete' };

        if (result !== null && (typeof result === 'boolean' || result.length > 0)) {
            params.result = result.toString();
        }

        if (message && message.length > 0) {
            params.message = message;
        }

        return this._httpHelper.doVvClientRequest(url, opts, params, null);
    }

    /**
     * Builds the full URL of a StudioApi resource, on the `useBaseUrl` host when one is set.
     * @private
     * @param {string} resourceUri
     * @returns {string}
     */
    __getUrl(resourceUri){
        if (this._baseUrl) {
            return this._baseUrl + this._httpHelper._sessionToken.apiUrl + resourceUri;
        }
        return this._httpHelper.getUrl(resourceUri);
    }

    /**
     * Replaces the access token of the StudioApi session with a JWT that VVCore issues now.
     * @private
     * @returns {Promise<void>}
     * @throws {Error} VVCore gives no JWT, or the JWT expires within 30 seconds.
     */
    async __useFreshJwt(){
        const sessionToken = this._httpHelper._sessionToken;
        try {
            const jwt = await this._getUserJwt(sessionToken.audience);
            if (new Date(jwt.expires) < new Date(Date.now() + 30 * 1000)) {
                throw new Error('Cannot use the JWT for StudioApi: it expires within 30 seconds');
            }
            sessionToken.convertToJwt(jwt);
        } catch (error) {
            debug('Failed to get a JWT for studioApi.scripts: %s', error.message);
            throw error;
        }
    }
}

export default ScriptManager;

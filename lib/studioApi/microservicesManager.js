/**
 * Runs Microservices and reports the Completion of scheduled Runs through the StudioApi.
 */
export class MicroservicesManager {
    /**
     * @param {object} httpHelper - The HTTP helper of the StudioApi session.
     */
    constructor(httpHelper){
        this._httpHelper = httpHelper;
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
     */
    async run(name, data, usId){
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
     *
     * The message must stay out of the request URL: StudioApi logs the URL, a message can hold personal data, and
     * a URL over StudioApi's request-line limit (about 8 KB) is refused.
     * @param {string} runToken - The Run token that the scheduled Run received.
     * @param {boolean|string|number} [result] - The Run result. Omitted when not given, `null` or an empty string.
     * @param {string} [message] - A message that describes the result, sent as the JSON body `{ "message": "..." }`.
     *   No body is sent when it is empty or not given.
     * @returns {Promise<string>} JSON string from StudioApi.
     */
    async complete(runToken, result, message){
        const resourceUri = this._httpHelper._config.ResourceUri.StudioApi.ScheduledRunCompletion
            .replace('{runToken}', encodeURIComponent(runToken));
        const url = this.__getUrl(resourceUri);
        const opts = { method: 'POST' };
        const params = { action: 'complete' };

        // scheduledProcess.postCompletion has its own result rule and sends message in the query, where VVCore reads it.
        // Keep postCompletion as in 2.1.0 and do not share this code: scripts written for 2.1.0 depend on it.
        if (result !== undefined && result !== null && result !== '') {
            params.result = String(result);
        }

        const body = message && message.length > 0 ? { message } : null;

        return this._httpHelper.doVvClientRequest(url, opts, params, body);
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
}

export default MicroservicesManager;

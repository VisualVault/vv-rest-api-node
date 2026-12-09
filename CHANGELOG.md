# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).


## [Unreleased]

### Changed
- **Breaking:** a POST that fails with `ECONNRESET`, `ETIMEDOUT` or `ESOCKETTIMEDOUT` now rejects at once and is not sent again. These errors can come after the server already has the request, so a retry could run a write twice: a `studioApi.microservices.run` that got a reset while StudioApi ran the Microservice ran the Microservice again, and the caller saw a normal success. A POST on a stale keep-alive socket also fails this way. The error does not change: a `TypeError('fetch failed')` with the system error code on `cause.code`.
  - `GET`, `HEAD`, `OPTIONS`, `PUT` and `DELETE` are still retried up to 3 times on these errors.
  - Every method, POST included, is still retried on `ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN` and `EHOSTUNREACH`, which prove the request was not sent.
  - The OAuth token requests (password grant and refresh token) are still retried on every connection error, because asking for a token twice does no harm.

## [2.2.0-beta.4]

### Changed
- `studioApi.microservices.complete(runToken, result, message)` sends `message` in a JSON body (`{ "message": "..." }`) and no longer puts it in the query string. StudioApi logs the full request URL, and a message can hold personal data. A message over about 8 KB also made the URL longer than StudioApi's request-line limit, so the Completion was refused and the Run stayed `Dispatched`. `action` and `result` stay in the query, and the signature does not change. When `message` is empty or not given, no body is sent. A StudioApi that does not read the body yet ignores it and still completes the Run, but loses the message. `scheduledProcess.postCompletion` does not change and still sends `message` in the query string to VVCore.

### Fixed
- The declared TypeScript return types of 12 methods now match what they return at runtime. Every HTTP call resolves with the response text, and a file download resolves with a `Buffer`. Runtime behavior does not change. TypeScript code that relies on the old types can fail to compile, for example code that assigns a result to a variable of type `object`, or that treats the `getFormInstancePDF` result as a `string`. To get an object from a string result, parse it with `JSON.parse`.
  - `Promise<object>` becomes `Promise<string>`: `studioApi.workflow.getWorkflow`, `getWorkflowByName`, `getWorkflowVariables`, `triggerWorkflow`, `terminateWorkflow`, `GetWorkflowHistoryForObject` and `GetRunningWorkflowForObject`; `objectsApi.models.getModels` and `getModelById`; `studioApi.permissions.getUserFeatures`; `notificationsApi.users.forceUIRefresh`.
  - `Promise<string>` becomes `Promise<Buffer>`: `forms.getFormInstancePDF`, which downloads the PDF as bytes, as `reports.getReportPDF` does.

## [2.2.0-beta.3]

### Added
- `client.studioApi.microservices`, a public manager for Microservices. New scripts call it in place of `scripts.runWebService` and `scheduledProcess.postCompletion`, which keep calling VVCore. It exists when StudioApi is enabled for the Database, next to `workflow` and `permissions`. Its routes are served by the .NET StudioApi. While `studioApiUrl` names the Lambda StudioApi, which has no Microservices routes, point it at the .NET host with `useBaseUrl`.
- `studioApi.microservices.run(name, data, usId)` posts `data` as the request body to the StudioApi route `StudioApi.MicroserviceRun` (`POST /api/v1/Microservices/run?name=&usId=`), the same body that `scripts.runWebService` sends. `usId` is omitted when not given. It returns the `{ meta, data }` envelope unparsed, as every manager does.
- `studioApi.microservices.complete(runToken, result, message)` posts the Completion of a scheduled Run to `StudioApi.ScheduledRunCompletion` (`POST /api/v1/Microservices/runs/{runToken}/completion`) with `action=complete`. `result` is sent as a string and is omitted when not given, `null` or empty.
- `studioApi.microservices.useBaseUrl(url)` sends `studioApi.microservices` requests to another StudioApi host. `workflow` and `permissions` keep `studioApiUrl`. `null` or an empty string goes back to `studioApiUrl`.

### Removed
- `VVClient.setCompletionTarget(target)` and the `CompletionTarget` constant, with its exports from the package root and `visualvault-api/constants`. Both were added in 2.2.0-beta.1. `scheduledProcess.postCompletion` always posts to VVCore again, as in 2.1.0. Call `studioApi.microservices.complete` to post a Completion to StudioApi.
- The internal `studioApi.scheduledRuns` manager and `studioApi.useJwt`, replaced by `studioApi.microservices`.

## [2.2.0-beta.2] - 2026-11-13

### Added
- `client.utilization`, a Utilization module exposing LoginEvent queries. `utilization.loginEvents.getLoginEvents(options)` returns one page as the unparsed response string, and `utilization.loginEvents.iterateLoginEvents(options)` is an async iterator yielding one unparsed page string per iteration. Both take a single options object (`startDate`, `endDate`, `take`, `cursor`, `params`) rather than positional arguments. Dates accept a `Date` or a string and are formatted from UTC parts. The parsed shape is published as the exported typedefs `LoginEvent`, `LoginEventsPage`, `LoginEventsMeta` and `LoginEventsResponse`, for casting the result of `JSON.parse`. The iterator throws the exported `StaleCursorError` when a data load invalidates the Cursor mid-walk, and never restarts the walk itself. Both return the string unparsed, as every manager in this library does: the Utilization service answers every request with HTTP 200 and reports the real outcome in the envelope's `meta.status`, so a caller checks `meta.status` themselves. `iterateLoginEvents` is the one place the module reads a response, because it has to take the Cursor out of the envelope to reach the next page.
- The Utilization service host is discovered after authorization from `GET /configuration/utilizationapi`. `client.utilization` is `null` when the instance reports no enabled Utilization service, or when that route does not exist, and authorization succeeds either way.

### Fixed
- A session belonging to a specialized API (`client.docApi`, `client.formsApi`, `client.objectsApi`, `client.studioApi`, `client.notificationsApi`, `client.utilization`) now refreshes its own token. Each of these runs on its own host, and its session no longer carried the VVCore address that issues tokens, so a call made once the token neared expiry failed with `Unable to obtain Authorization, error: Error: Unknown response for JWT: HTTP 404` and the caller had to authorize again. `SessionToken` now carries the issuer address, the refresh is aimed at it, and the re-acquired token is applied to the session instead of being discarded. This is what let `utilization.iterateLoginEvents` walk past a token boundary; the failure needed a client held past its token lifetime, so a short-lived client never saw it.
- `getVaultApiFromJwt` now creates NotificationsApi, so `client.notificationsApi` carries the module on a client authorized with a JWT the caller already holds. Both of its authorization paths created every other specialized API and left this one `null`, where a client from `getVaultApi` had it.

## [2.2.0-beta.1] - 2026-11-10

### Added
- `VVClient.setCompletionTarget(target)` sets where `scheduledProcess.postCompletion` sends the Completion of a scheduled Run. With `CompletionTarget.StudioApi` (`'studioapi'`), the Completion goes to the StudioApi route `StudioApi.ScheduledRunCompletion` (`POST /api/v1/Microservices/runs/{runToken}/completion`) with a fresh JWT for the script user, and never to VVCore. If the client has no enabled StudioApi, or the JWT from VVCore expires within 30 seconds, `postCompletion` rejects. Unknown values are logged and keep the VVCore route. With no target, `postCompletion` is unchanged.
- `CompletionTarget` constant (`CompletionTarget.StudioApi`), exported from the package root and `visualvault-api/constants`
- `test:unit` npm script and `vitest.unit.config.js` for unit tests that need no live credentials
- Connection retry for every VV HTTP call (CRUD calls, stream upload and download, token acquisition and refresh). When no HTTP response comes back (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `ESOCKETTIMEDOUT`, `ENOTFOUND`, `EHOSTUNREACH`, `EAI_AGAIN`), the call is retried up to 3 times with a delay of 250 ms times the attempt number. Each retry is logged on the `visualvault:http` debug namespace. HTTP error responses are not retried by this mechanism, and the 429 retry is unchanged. All methods are retried, POST and PUT included, so a connection reset after the request was sent can repeat a write.

## [2.1.0] - 2026-10-14

### Added
- ESLint with `eslint-plugin-jsdoc` configured to error on missing JSDoc for all public API files
- `lint` npm script
- Lint job in CI pipeline
- Typed all `VVClient` manager properties in `VVRestApi.js` (replaced `{*}` annotations with real manager class types, enabling typed IntelliSense on the top-level client)
- JSDoc added to all public methods with accurate parameter types, descriptions, and return types:
    - `DocumentManager`
    - `ObjectManager`
    - `ModelManager`
    - `FormInstanceManager`
    - `UserNotificationManager`
    - `RolesAndPermissionsManager`
    - `WorkflowManager`
    - `LibraryManager`
    - `SitesManager`
    - `UsersManager`
    - `CustomerDatabaseManager`
    - `CustomerManager`
    - `EmailManager`
    - `FilesManager`
    - `ConfigurationManager`
    - `CurrentUserManager`
    - `CustomQueryManager`
    - `DropdownListsManager`
    - `GroupsManager`
    - `IndexFieldsManager`
    - `LanguageResourcesManager`
    - `LayoutsManager`
    - `OutsideProcessesManager`
    - `ProjectsManager`
    - `ReportsManager`
    - `ScheduledProcessManager`
    - `ScriptsManager`
    - `SecurityMembersManager`
    - `DocumentsManager`
    - `FormsManager`
- `check:types` npm script: runs `@arethetypeswrong/cli` on the packed package, then compiles a strict TypeScript consumer (`skipLibCheck: false`) against the published declarations. Runs in CI and in `prepublishOnly`.
- "TypeScript / IntelliSense" section in README

### Fixed
- The published types resolve without installing `@types/node` yourself. `@types/node` (`>=20`) is now a runtime dependency.
- CommonJS `require()` consumers now get CommonJS type declarations (`.d.cts`). Before, they got the ESM declarations, and TypeScript mistook the CommonJS entry for ESM.
- `visualvault-api/constants` and `visualvault-api/VVRestApi` types now resolve under `moduleResolution: node10`.
- `WorkflowManager.getWorkflowVariables` types no longer fail to compile (error TS1016) when `skipLibCheck` is `false`. `params` is now a required parameter typed `object | null`. Pass `null` when there are no parameters.

## [2.0.0] - 2026-04-10

### Added
- ES module support with CommonJS compatibility
- TypeScript definitions for better IDE support
- Comprehensive documentation in README
- Proper .npmignore to reduce package size
- Vitest test framework
- Add CurrentUserManager
- Add DropdownListsManager
- Add LanguageResourceManager
- New Methods in DocumentsManager, GroupsManager, IndexFieldsManager, LibraryManager, ReportsManager, SitesManager
- Add getDocumentWebDavUrl and getDocumentWopiUrl methods
- Add addIndexFieldToFolder method


### Changed
- **BREAKING**: Updated client so that DocApi and ObjectsApi methods have individual namespaces
- **BREAKING**: Class `authorize` renamed to `Authorize` to follow JavaScript PascalCase convention for classes (use `new vvRestApi.Authorize()` instead of `new vvRestApi.authorize()`)
- **BREAKING**: Extended API modules (`docApi`, `formsApi`, `objectsApi`, `studioApi`, `notificationsApi`) now return `null` when not enabled instead of throwing `ReferenceError` on access. Check availability with `if (client.docApi)` or use optional chaining `client.docApi?.method()`.
- **BREAKING**: `IndexFieldsManager.putIndexFields()` renamed to `addIndexFieldToFolder()` (same parameters, new name)
- **BREAKING**: `FormsManager.returnField()` now returns a new `ReturnField` object instead of setting properties on the manager instance. Code that read `client.forms.id` or `client.forms.name` after calling `returnField()` must use the returned object instead.
- **BREAKING**: Q promise library replaced with native Promises. Code using Q-specific methods (`.fail()`, `.fin()`, `.progress()`) on returned promises must migrate to standard `.catch()` / `.finally()`.
- **BREAKING**: `request` npm module replaced with native `fetch()`. Proxy support via environment variables or `request`-specific behaviors (cookie jars, redirect handling) may differ.
- Replaced `console.log` calls during authentication with `debug` library (silent by default, enable with `DEBUG=visualvault:*`).

### Removed
- Express server components (app.js, routes/, views/, public/)
- Server-specific dependencies
- Sample scripts (available in separate microservices repository)
- Development files and runtime artifacts

## [1.2.0]

### Added
- Objects API support
- Enhanced document and forms API functionality

---

For the complete history before the extraction, see the [original repository](https://github.com/VisualVault/nodeJs-rest-client-library).

# Rapport d'usage de l'IA - TP1

*Pour chaque mission, détailler et fournir des explications concernant : objectif; prompt principal; plan proposé par l'agent; vérifications réalisées par le binôme; erreurs ou propositions rejetées; fichiers effectivement modifiés; preuve de fonctionnement; ce que chaque membre sait maintenant expliquer sans l'agent.*
------------

**NOTE: All logs present go from what has been first done to the last**

**AI Utilisation in the Report and the Practical Work**
-----

* Within this report and also the practical work, `Co-Pilot` was used to not only do the tasks at hand (the missions) but also to give information about certain terminology like `"JWT" or "AIC"` and comparisons like `the Signal & the localStorage` along with helping to write the report (in actuality, the model inserted itself into writing a part of it). Co-Pilot was essentially accessible thanks to `VisualCode Studio's integration` of the AI model. Whilst using Co-Pilot, the LLM's it tended to use were `Chat GPT's 5-6 Luna` and `Chat GPT'S 6 Luna`, both of which are advanced language models available for use `(as of writing this report)`. Generally, Co-Pilot achieved `great success` in completing the tasks it was given whilst using `tokens (AIC's)` in an agreeable manner. The tokens in question could be found at the right side of the terminal that is used to run Co-Pilot itself:

![alt text](image-20.png)

* A note has to be made on its performance however as there was an instance in which Co-Pilot, or rather `gpt-6-luna` hallucinated by assuming that certain imagery still contained `unredacted` JWT information which could've "potentially" caused a security problem. The `following imagery` is a look into the hallucination at hand:
-----
* (The redactions were made after the AI pointed out the imageries in question)

![alt text](image-21.png)

* (The AI model/the LLM hallucinates)
![alt text](image-22.png)

* (The hallucination being pointed out with other additional mistakes)
![alt text](image-23.png)

* (The model realizing that it hallucinated and giving a proper response)
![alt text](image-24.png)
-----

**Log -> 21/09/2026**
-----------------

* Got refreshed on that ahs been done last week via starting 'npm's on both the back and front-ends.

* Tried setting up Gemini within VSCode and ultimately succeeded but thinking about connecting up Copilot via signing in with a google account due to Gemini that was set up being very slow to respond.

**Log -> 26/09/2026**
-------------------

* Used Gemini's 3.6 Flash to explain "SUJET_ETUDIANT_TP1.md" in English for better comprehension.

* Created a Git-Hub account and created both Codex and Co-Pilot session windows on the current course repository.

  **Mission 0:**
  -----
  * Used Copilot to read `SUJET_ETUDIANT_TP1.md` and `API_CONTRACT.md`, inspect the Angular login flow, and create the annotated sequence diagram in `MUSIC_APP_DIAGRAMME.md`. The diagram was created first in French and later in English for better comprehension on my end.

  ![alt text](image.png)
  ----

  ![alt text](image-1.png)
  ----

  ![alt text](image-2.png)
  ----

  ![alt text](image-3.png)
  ----

  ![alt text](image-4.png)


  **Mission 1:**
  -----

  * Asked Copilot to understand Mission 1 thoroughly, present the choice between completing the existing frontend or rewriting it, and then implement the selected approach step by step. At the end, chose to complete the frontend rather than to completely rewrite it as the general basis of the frontend (i.e. the Signals, guard, routes etc.) seemed reason enough to not go through the rewriting process.

  ![alt text](image-18.png)

  ![alt text](image-19.png)

  * The modified files are as follows: `frontend-starter/src/app/components/app/app.html`, `app.ts`, `login-page/login-page.html`, `login-page/login-page.ts`, `register-page/register-page.html`, `register-page/register-page.ts`, `profile-page/profile-page.html`, `profile-page/profile-page.ts`, `shared/interceptors/auth.interceptor.ts`, and the new `shared/utils/api-error.ts`.

 * Additional behavior implemented: registration and login now validate inputs, show understandable errors, prevent duplicate submissions, save the JWT through `AuthService`, update `currentUser`, and redirect after success. The shell now offers logout and clears local authentication state. The profile page loads `/api/users/me` on entry and updates the name through `PUT /api/users/me`. Protected `401` responses clear local authentication and redirect to `/login`; public login and registration requests are not given an old JWT.

 * Verification: `npm run build` completed successfully and generated the Angular bundle. `npm test` could not run because the repository does not include a DOM test environment (`JSDOM` or `Happy Dom`); no new dependency was added. Browser Network-panel verification remains a manual checkpoint for the binôme: successful login, rejected login, and `/api/users/me`, while never recording a password or JWT. 

    * The application in on itself includes the possibility of creating a DOM via htmlparser2's dom (refer to    `\TechnosWeb_M1_INFO_2026_2027\frontend-starter\node_modules\domutils[or \domelementtype, \do-serializer etc.]`). But the application does not specificly include test environments within its frontend such as `JSDOM` or `Happy Dom` and thus the local browser page cannot truly be tested via `npm test`.



**Log -> 27/09/2026**
-----------------

* Started testing the new additions made with Co-Pilot (that used gpt-5.6-luna). Opened the Guitar Practice Cloud application
  and disconnected from the demo account. Then tried to enter an email address that I used and a made up password, only to be
  confronted by an "Identifiants incorrects" message with also the backend bash terminal giving a 401 error:

  * The Incorrect identification error

![alt text](image-5.png)

  * The 401 error on the backend bash terminal

![alt text](image-6.png)

* Created a new account:

![alt text](image-15.png)

![alt text](image-16.png)

* Changed the name of the newly created account from "Bazinga" to "TheBigBangFan":

![alt text](image-9.png)
---------------------------------------------------------------------

**Network screenshots of authentication requests (as requested by the "Livrables TP1" part):**
--------

 * A successful authentication request:

![alt text](image-10.png)

![alt text](image-13.png)

![alt text](image-14.png)

 * A unsuccessful authentication request:

![alt text](image-11.png)

![alt text](image-12.png)

 * A modification of /api/users/me (or a username change request):

![alt text](image-7.png)

![alt text](image-8.png)

![alt text](image-17.png)
 
 * **This part concerns the changing of the username "Something" to "something"**
---------------------------------------------------------------------

**Difference Between **Signal** and **localStorage** and Their Utilisation Within the Music Application**
----------

  * **Signal**
    ----------
    Signal is a value that the Angular app utilizes to make immediate reactive changes to the application. This value is not stored unless the Angular application also has a **localStorage** component. After refreshing the web page, the Signal value, party gathered via user input (currentUser), is lost and reset to a **null** value.

  * **localStorage**
    ----------
    A localStorage component is a `key/value web storage` (essentially a web "dictionary") that houses certain values (gpc_token as in user profile token) for `later reference and usage`. The values that reside within the localStorage persist even after refreshing the browser page, unlike the Signal.

  * **Music App Utilisation**
    ----------
    Within the application, the Signals are taken from both `user inputs` (currentUser) and the `localStorage(gpc_token)` to update parameters/checks that are needed to access certain UI pages which are otherwise blocked off. These parameters are in the form of functions such as `currentUser`, which is taken from user input, and `token`, which is taken from localStorage's `gpc_token`. For localStorage, the application takes the, now applied, Signals to store them for `persistence purposes`. Within the application, both `the Signal` and `the localStorage` are coordinated by `AuthService` which manages authentication throughout the Angular application.

# Rapport d'usage de l'IA - TP2

**NOTE: All logs present go from what has been first done to the last**
**NOTE: AI (gpt-6-luna & mai-code-1.1-flash) was used in making changes to the application & additions to the report**

**Log -> 03/10/2026 - 05/10/2026**
--------------------

**Mission 2: Pagination implementation and verification**
--------------------------------------------------------

* Verified that the backend contract is the paginated `Page<Track>` object with `items`, `page`, `limit`, `total`, and `pages`, and confirmed that pagination must be server-side rather than local slicing on the client.

* Updated the UI state and request flow in `frontend-starter/src/app/components/tracks-page/tracks-page.ts` and `tracks-page.html` to preserve the intended behavior:

  - the library keeps the current page and total page count in Angular Signals;
  - each page change triggers a fresh HTTP request to the backend;
  - the loading state is set before the request and cleared afterward;
  - errors are surfaced to the user with a clear message;
  - buttons are disabled correctly at the lower and upper bounds;
  - empty states remain visible when the list is empty.

* The following files were specifically modified for Mission 2:

  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

* Verification performed after the change:

  - `npm run build` executed successfully in `frontend-starter`
  - Angular compilation passed without errors.

* Result: the page is now aligned with the TP2 pagination logic and no longer relies on a local paginated array derived from the whole dataset.

**Mission 3: Upload, secure audio fetch and playback**
------------------------------------------------------

* Implemented frontend upload validation before the HTTP call:

  - requires a selected file;
  - accepts only the same audio MIME types as the backend;
  - rejects files larger than 25 MiB;
  - shows a clear error and clears an invalid file selection;
  - displays server-provided upload error messages where available.

* Frontend validation improves the experience by giving immediate feedback and avoiding preventable uploads, but does not replace backend validation: users can bypass the UI and craft requests directly, so the backend remains the security boundary.

* Completed the requested upload states: progress display, submit disabling during an active upload, server/validation errors, success feedback, clearing title and file input after success, and reloading page 1.

* Improved the track list into responsive semantic cards showing title, original filename, MIME format, readable size/date, and labeled play/delete actions.

* Playback now identifies the selected track, reports clear loading/playback errors, releases an existing ObjectURL when switching tracks, and revokes the final ObjectURL when the component is destroyed.

* Files changed for the required Mission 3 frontend work:

  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.css`
  - `frontend-starter/src/app/shared/services/track.service.ts` (upload progress and existing API calls)

* Verification: `npm run build` completed successfully after these changes.

* Manual browser Network-panel verification is still required for the project deliverables; compilation alone does not provide those screenshots or demonstrations.

**Questions Concerning Memory Buffering and Streaming**
------------------------------------------------

* (Question) *Does the backend send the entire file in memory, or can it send it progressively from disk?*
  - The Express route uses `res.sendFile()` to serve the file stored on disk. The server can transfer it progressively rather than first reading and holding the complete audio file in application memory. This is server-side file delivery; it does not mean the Angular client receives a usable Blob before its response body is complete.

* (Question) *With `HttpClient` and `responseType: "blob"`, when does the component generally receive the file?*
  - The component's response callback generally receives the Blob after the browser has received the complete HTTP response body. Angular can also expose progress events when progress reporting is enabled, but the final Blob is used once that response is complete.

* (Question) *If the library contains 100 tracks, are all 100 audio files loaded into memory as soon as the list appears?*
  - No. The paginated list request returns track metadata, not the audio bytes. The audio endpoint is called only when the user chooses a track. In the current Blob approach, that selected track's response is downloaded and represented as a Blob; the other 99 audio files are not fetched just by displaying the list.

* (Question) *What would differ with 100 `<audio>` elements using direct HTTP URLs?*
  - Each element would let the browser request and manage its media resource directly, without an intermediate JavaScript Blob. Depending on `preload` and browser behavior, many elements can initiate metadata or media requests, so this can cause extra network and resource use; it does not necessarily mean all 100 complete files are immediately downloaded. A normal `<audio src>` request also cannot use the Angular interceptor to attach the JWT Authorization header.

* (Question) *Why must the URL created by `URL.createObjectURL` be revoked?*
  - The URL keeps a browser-managed reference to its Blob. Calling `URL.revokeObjectURL()` releases that URL reference when it is no longer needed, avoiding unnecessary retention of the Blob and related resources when tracks are replaced or the component is destroyed.

**Optional Additions to the Application**
------------------------------

* Suppression with confirmation:
    * Implemented the next selected optional improvement using the existing authenticated `DELETE /api/tracks/:id` endpoint; no backend or API-contract changes were needed.

    * Added `TrackService.delete(id)` and a per-track delete action that asks for confirmation before sending the request. Duplicate delete requests are prevented while a delete is in progress.

    * On success, the UI displays a status message and reloads the current server-paginated page. If the deleted track was the only item on a later page, the component moves back one page before reloading. On failure, a clear error message is displayed.

    * Files changed:

      - `frontend-starter/src/app/shared/services/track.service.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

* Verification: `npm run build` completed successfully after this change.
------
* Readable size & dates:
    * Added human-readable formatting for track file sizes and addition dates in each library entry.

    * Sizes are displayed using appropriate byte units (B, KB, MB, GB), with locale-aware numeric formatting; dates use the browser's locale and timezone. Invalid metadata values receive a clear fallback label.

    * The track entries also expose the MIME format alongside the original filename, size, and date.

    * Files changed:

      - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

    * Verification: `npm run build` completed successfully after this change.
------
* Filtering by audio title:
    * Added a title filter for the currently loaded server page, as selected. It is case-insensitive and updates reactively as the user types.

    * The filter is explicitly scoped to the current page because the existing API contract has no title query parameter. Pagination remains server-side; the frontend does not fetch the entire library or paginate a local copy.

    * The empty state distinguishes between a page with no tracks and a filter with no matches.

    * Files changed:

      - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

    * Verification: `npm run build` completed successfully after this change.
------
* Upload progression bar
    * Implemented the first missing UI improvement requested by the TP2 upload mission: an upload progress bar while a file is being sent to `POST /api/tracks`.

    * The upload request now uses Angular `HttpClient` `reportProgress: true` and `observe: 'events'` so the frontend can compute a percentage from `UploadProgress` events.

    * Updated files:

      - `frontend-starter/src/app/shared/services/track.service.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.html`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.css`

    * Behavior now implemented:

      - progress percentage is computed from network transfer events;
      - a visible progress bar is displayed during upload;
      - the submit button is disabled during upload to avoid double submission;
      - success and error messages are shown to the user;
      - the page remains aligned with the server-side workflow after a successful upload.

    * Verification performed:

      - `npm run build` completed successfully in `frontend-starter`.
------
* Refreshing after deletion:
    * After a track is deleted successfully, the library reloads the currently selected server-paginated page so the removed track disappears from the list without needing a manual refresh.

    * If the deleted track was the only item on a page after the first, the current page is moved back by one before reloading. This keeps the user on a valid page and avoids leaving the library on an empty out-of-range page.

    * The deletion success or error is displayed in the interface, and the existing server pagination flow is preserved.

    * Files changed:

      - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
      - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

    * Verification: `npm run build` completed successfully after this change.

**Advanced Implementation — Cover Image**
--------------------------------

* Chosen mandatory advance option: allow the user to upload an optional cover image alongside a new track's audio.

* Implemented behavior:

  - the frontend accepts JPEG, PNG, or WebP cover files up to 5 MiB and appends the optional file to the existing multipart upload as `cover`;
  - the backend filters the cover MIME type, limits the file count and size, checks the image's binary signature, generates a server-side filename, and stores the image on disk;
  - MongoDB stores only cover metadata and an unexposed internal filename;
  - paginated track responses include either `cover: null` or safe cover metadata;
  - the authenticated `GET /api/tracks/:id/cover` endpoint checks ownership before returning image bytes;
  - the Angular client fetches covers through `HttpClient` so the auth interceptor supplies the JWT, creates temporary ObjectURLs for thumbnails, and revokes them when changing pages or destroying the component;
  - deleting a track removes its cover file as well as its audio file.

* Updated `API_CONTRACT.md` in the same change to document the optional multipart field, image constraints, response shape, new cover route, authentication, and errors.

* Files changed for this advanced feature:

  - `backend/src/app.js`
  - `backend/src/models/Track.js`
  - `backend/test/api.test.js`
  - `API_CONTRACT.md`
  - `frontend-starter/src/app/shared/models/track.model.ts`
  - `frontend-starter/src/app/shared/services/track.service.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.css`

* Verification performed:

  - Angular `npm run build` passed;
  - backend `npm test` passed (2 tests);
  - live API integration against MongoDB verified successful cover upload, public metadata without the internal stored filename, authenticated image retrieval, unauthorized request rejection, invalid image signature rejection, and successful deletion/cleanup.
  - additional live checks verified the paginated metadata response, the 5 MiB cover limit (`400`), and the hard Multer file limit (`413`).

* The alternative Web/ID3 lookup approach was not implemented. It would need a reliable metadata extraction strategy and an image service, plus matching, licensing/attribution, accessibility, privacy, and external dependency considerations.

* Runtime note: the integration tests used a temporary updated backend on port `3101`, which was stopped after verification. A pre-existing backend process on the frontend's configured port `3000` returned `404` for the new cover route, so that process must be restarted from the updated `backend/` source before using the cover feature through the Angular proxy.
-----------------

**Network Checkpoint Screenshots**
-----

  * Changing of the page modifying the `page` parameter:

  ![alt text](image-36.png)

  ![alt text](image-37.png)

  * The upload containing the `title` and `audio` sections:

  ![alt text](image-38.png)

  * The response of "reading" being an audio flux:

  ![alt text](image-39.png)

  ![alt text](image-40.png)

  * `Error 400` for invalid file:

  ![alt text](image-41.png)

  ![alt text](image-42.png)

  * **Note: This was possible thanks to the following code (provided by Co-Pilot using `gpt-6-luna`)->**
    * const form = new FormData();
      form.append("title", "Invalid-file test");
      form.append("audio", new File(["not audio"], "invalid.txt", { type: "text/plain" }));

      const token = localStorage.getItem("gpc_token");
      if (!token) throw new Error("Log in first: no auth token was found.");

      fetch("/api/tracks", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form
      }).then(async response => ({
        status: response.status,
        body: await response.json()
      })).then(console.log); 

  * An audio file being visible to only its owner/user:

  ![alt text](image-43.png)

  ![alt text](image-44.png)

  ![alt text](image-45.png)

  ![alt text](image-46.png)

  * **Note: This was possible thanks to the following code (provided by Co-Pilot using `gpt-6-luna`) ->**

    * Console:
      fetch("/api/tracks/PASTE_TRACK_ID_HERE/audio", {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("gpc_token")}`
        }
      }).then(response => console.log("Audio request status:", response.status));


**Network Captures for "Livrables TP2"**
-----


  * **Reading of the audio file through Dev Tools/Network**

    ![alt text](image-25.png)

  * **Audio Upload Network/DevTool Capture**

    ![alt text](image-26.png)

    ![alt text](image-27.png)

    ![alt text](image-28.png)

    ![alt text](image-29.png)

    ![alt text](image-30.png)

    ![alt text](image-31.png)

  * **Pagination Network/Devtool Capture**

    ![alt text](image-32.png)

    ![alt text](image-33.png)

    ![alt text](image-34.png)

    ![alt text](image-35.png)
---------------------------------------------------------------------

# Rapport d'usage de l'IA - TP3

**Log -> 18/10/2026**
--------------------

**Mission 5: Track deletion**
----------------------------

* Reused the existing authenticated `DELETE /api/tracks/:id` flow through `TrackService`; the component does not call `HttpClient` directly, and the backend and API contract were left unchanged.

* Kept the confirmation prompt and per-track deleting state, which prevents duplicate deletion requests while one is in progress. Successful deletion now produces an Angular Material SnackBar and refreshes the current paginated page. If the deleted item was the only item on a later page, the page moves back before reloading.

* Added explicit handling for `404` responses. Since the backend returns `404` when a track is missing or belongs to another account, the SnackBar explains that the track is unavailable and the list is refreshed. Other server-provided errors are surfaced in an error SnackBar.

* The list loader now moves back to the last available server page if a refresh reports that the current page has become out of range, covering stale-page cases after an item disappears elsewhere.

* The Angular route guard and disabled UI controls are not authorization boundaries: a client can bypass them and send an HTTP request directly. The backend verifies the JWT and queries the track using both its ID and the authenticated owner's ID before deleting it.

* Files changed:

  - `frontend-starter/package.json`
  - `frontend-starter/package-lock.json`
  - `frontend-starter/src/styles.css`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

* Verification performed:

  - `npm run build` completed successfully in `frontend-starter`;
  - `npm test` passed in `backend` (2 tests);
  - at the time Mission 5 was completed, frontend tests could not start because the DOM test environment was not configured; Mission 7 later added `jsdom` and configured the Angular unit-test target;
  - browser verification is documented in the TP3 deliverables below: the successful deletion shows the confirmation flow, success SnackBar, and `DELETE` request returning `204 No Content`.

* Installing Angular Material reported 10 npm audit advisories (2 moderate, 5 high, 3 critical). No automatic audit fix was applied because dependency remediation is outside this mission's scope.

**Mission 6: Upload progress states**
------------------------------------

* Preserved the existing upload request's Angular HTTP event stream (`observe: 'events'` and `reportProgress: true`). The component calculates a percentage from `UploadProgress.loaded / total`, and handles the final `Response` separately; a progress-enabled request emits transfer events before its final response, unlike a request that only returns a final result.

* The interface distinguishes idle (no active progress bar), uploading (percentage and disabled controls), success, and failure. The title, audio and optional cover inputs are disabled while sending, the submit button is disabled and changes its label, and `upload()` returns immediately if an upload is already in progress. The title control is re-enabled on both success and error paths.

* No password or JWT is written to the upload progress UI or its logging statements.

* Files changed:

  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`

* Verification performed:

  - `npm run build` completed successfully in `frontend-starter`;
  - browser captures show the upload pending with the progress UI visible, followed by successful completion and a `201 Created` response;
  - the pending capture shows `0%`, so it proves the in-progress state but not an intermediate percentage increasing during transfer. A capture between `1%` and `99%` would make the percentage progression more explicit.

**Mission 7: Automated tests**
-----------------------------

* Configured the Angular unit-test builder to use the existing `gpc:build` target and added `jsdom` so Vitest can run frontend tests in a simulated DOM. Tests use `HttpTestingController`; they do not call the backend or require MongoDB.

* Added focused tests for:

  - `AuthService.login()` posting the expected credentials to `/api/auth/login` and storing the simulated result;
  - `TrackService.list()` requesting the selected `page` and `limit`, and returning the simulated page;
  - `TrackService.delete()` sending `DELETE /api/tracks/:id`;
  - the auth interceptor adding a bearer header when a token exists;
  - upload multipart fields and transfer events arriving before the final HTTP response;
  - confirmed deletion followed by a list refresh, plus the stale/non-owned `404` handling;
  - upload progress state, upload error handling, re-enabling the title control after failure, and rendering the error in an alert element;
  - the auth guard redirecting a user without a token to `/login`, exercised through router navigation.

* Files changed:

  - `frontend-starter/package.json`
  - `frontend-starter/package-lock.json`
  - `frontend-starter/angular.json`
  - `frontend-starter/src/app/shared/services/track.service.spec.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.spec.ts`
  - `frontend-starter/src/app/shared/guards/auth.guard.spec.ts`

* Verification results:

  - `npm test` in `frontend-starter`: **9 tests passed**;
  - `npm run build` in `frontend-starter`: **passed**;
  - `npm test` in `backend`: **8 tests passed**.

* Browser Network-panel captures for a confirmed `DELETE` and upload are included below. Automated HTTP tests use simulated responses and complement, but do not replace, those browser captures.

* Follow-up coverage for the previously uncovered/partial assignment options: the guard redirect now has a dedicated router test, and the upload-error test verifies both the component state and the rendered alert message.

**Optional backend contract/security extension**
------------------------------------------------

* Added the six optional backend checks listed in TP3 to `backend/test/api.test.js`, without changing the backend routes or `API_CONTRACT.md`:

  - a protected route returns `401` when the JWT is missing;
  - a protected route returns `401` when the JWT signature is invalid;
  - an authenticated upload without an audio file returns `400`;
  - an authenticated upload with a disallowed audio MIME type returns `400`;
  - pagination honors the requested `page` and `limit`, returns the corresponding metadata, and scopes the query to the authenticated owner;
  - an authenticated user cannot read another user's track audio and receives `404`; the test asserts that the lookup includes both the track ID and requesting owner's ID.

* The pagination and ownership tests stub the relevant Mongoose model methods, so the HTTP contract and owner filter are exercised without requiring MongoDB. Authentication and multipart upload checks run through the real Express middleware and routes.

* Verification: `npm test` in `backend` passed with **8 tests total** (the original two plus these six optional checks). No backend application code or API contract changes were needed.

**Livrables for TP3**
---------------------

* Test reports — Expected results & observations:

| Test / check | Expected result | Observed result |
|---|---|---|
| Frontend: `AuthService.login()` | `POST /api/auth/login` with the supplied email/password; simulated response is returned and token stored. | Correct URL, method, body, response and stored token asserted; **passed**. |
| Frontend: `TrackService.list()` | `GET /api/tracks` sends the requested `page` and `limit`, then returns the simulated page. | URL and query parameters `page=2`, `limit=10` and response asserted; **passed**. |
| Frontend: `TrackService.delete()` | `DELETE /api/tracks/:id` completes successfully. | `DELETE /api/tracks/track-123` and simulated `204` completion asserted; **passed**. |
| Frontend: auth interceptor | A protected request with a token includes a Bearer `Authorization` header. | The expected header was present in the simulated request; **passed**. |
| Frontend: upload service events | Upload sends multipart audio/title, enables progress reporting, and emits upload progress before the final response. | Multipart body and `reportProgress` asserted; observed `Sent`, `UploadProgress`, then `Response`; **passed**. |
| Frontend: confirmed deletion | Confirmation precedes `DELETE`; success refreshes the list and reports success. | Confirmation, `DELETE`, `204`, list reload, empty refreshed list and success SnackBar asserted; **passed**. |
| Frontend: stale/non-owned deletion | A `404` reports the track is unavailable and refreshes the library. | Simulated `404`, unavailable message, and refreshed list asserted; **passed**. |
| Frontend: upload progress/error UI | Progress updates from HTTP events; after failure, controls recover and the error is shown to the user. | Simulated 25% progress and `400`; loading stopped, title control re-enabled, and alert rendered with the server message; **passed**. |
| Frontend: auth guard | A user without a token trying to navigate to a protected route is redirected to `/login`. | Router navigation ended at `/login`; **passed**. |
| Backend: health endpoint | `GET /api/health` returns `200` and `{ "status": "ok" }` without MongoDB. | Received `200` and the expected JSON; **passed**. |
| Backend: Mongoose schema/public track shape | User email is normalized; track owner relation and cover metadata visibility rules are correct. | Email normalization, owner reference, hidden storage name, and public cover metadata assertions passed; **passed**. |
| Backend: missing JWT | Protected tracks route returns `401` when Authorization is absent. | Received `401` with `Authentification requise`; **passed**. |
| Backend: invalid JWT | Protected tracks route returns `401` for an invalid signature. | Received `401` with `Jeton invalide ou expiré`; **passed**. |
| Backend: upload without audio | Authenticated multipart upload without an audio file returns `400`. | Received `400` with `Fichier audio requis`; **passed**. |
| Backend: rejected audio MIME | Authenticated upload with `text/plain` audio returns `400`. | Multer rejected the type; received `400` with `Format audio non accepté`; **passed**. |
| Backend: pagination | Requested page/limit are applied, metadata is correct, and query is scoped to the authenticated owner. | For `page=2&limit=3`, received `200`, expected page metadata; asserted skip `3`, limit `3`, and owner filter; **passed** without MongoDB. |
| Backend: cross-owner audio access | An authenticated user cannot retrieve a different owner's audio and receives `404`. | Received `404`; asserted database lookup contains both requested track ID and caller owner ID; **passed** without MongoDB. |
| Browser Network: successful deletion | After confirmation, the delete request returns `204 No Content` and the UI indicates success. | Screenshot `image-47.png` shows the success SnackBar, `DELETE`, `204 No Content`, and the refreshed list. |
| Browser Network: upload | Upload sends multipart data and succeeds with `201 Created`; while pending, the UI indicates upload state. | Screenshots `image-48.png`–`image-50.png` show the pending upload UI, multipart payload, success message, and `201 Created`. The pending image shows `0%`, not an intermediate percentage. |
| Frontend production build | `npm run build` completes without compilation errors. | Build completed successfully. |

- Network capture of a suppression and an upload:

  * Upload progress and request:

  - The request is pending under Slow 4G and the upload UI is active at `0%`:

    ![Upload pending with progress UI at 0 percent](image-48.png)

  - The completed request payload shows the multipart fields and the success message:

    ![Completed upload payload and success state](image-49.png)

  - The upload request returned `201 Created`; the Authorization value is redacted:

    ![Upload request returned 201 Created](image-50.png)

  - Note: the pending capture documents the uploading state but displays `0%`; an additional screenshot at an intermediate percentage would more directly demonstrate the percentage increasing.

  * Successful track deletion: confirmation, success SnackBar, and `DELETE` request returning `204 No Content`:

  ![alt text](image-47.png)


# Rapport d'usage de l'IA - Projet Web à deux


**Log -> 19/10/2026**
--------------------

* Created a Github page in order to do the project

**Log -> 17/11/2026**
--------------------

**Initial audio editor page and library track selection**
---------------------------------------------------------

* Added an **Open audio editor** action to the tracks library. Before navigation, it checks the authenticated user's library through `TrackService`. If the library is empty, it displays: “No audio files detected. Please add one to your library.” If tracks exist, it navigates to `/editor`.

* Added the authenticated `/editor` route and a first editor page that loads tracks from the existing library, lets the user select a track, and provides pagination when the library contains more than one page. No backend route or API contract was changed.

* At this initial stage, waveform display and audio-editing operations had not yet been implemented; those were added in the subsequent work below.

* Files changed:

  - `frontend-starter/src/app/routes.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.spec.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.css`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.spec.ts`

* Added tests for empty-library feedback, navigation when audio exists, and selecting a library track.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**13 tests passed**);
  - `npm run build` completed successfully.

* Browser verification has not yet been performed manually.

**Waveform display, playback, and seeking**
------------------------------------------

* Extended the editor so selecting a library track fetches its audio through the existing authenticated `TrackService.audio(id)` endpoint. The Blob is exposed to the audio player through an ObjectURL and decoded with the browser's Web Audio API to render a waveform.

* Added playback and pause controls, a Stop action that resets playback to the beginning, current-time/duration display, and waveform seeking. Clicking the waveform seeks to that position and starts playback if paused; if playback is already active, it continues from the selected position. Keyboard seeking is also supported.

* Added handling for loading, decoding, and playback errors, plus cleanup of the ObjectURL and audio context. No backend route or API contract was changed.

* Files changed:

  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.css`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.spec.ts`

* Added frontend tests for authenticated audio loading, waveform rendering, paused and active seeking, stop/reset behavior, and ObjectURL cleanup.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**14 tests passed**);
  - `npm run build` completed successfully.

* Manual browser verification remains outstanding, including playback and seek interaction with a real audio file and browser support for audio decoding.

**Log -> 30/11/2026**
--------------------

**Master and selected-range dB gain**
------------------------------------

* Added an “Entire track” dB slider at the top-right of the waveform panel. Changing it adjusts playback gain for the whole track and redraws waveform peaks to reflect the gain.

* Added drag-to-select for a time range. Selecting a range does not seek or resume playback. Right-clicking the selection opens a small gain editor; applying a dB value changes playback gain only in that time range and visibly redraws its waveform. The master and range settings are combined during playback, with short gain ramps at range boundaries.

* The selected range now retains and visibly displays its applied dB adjustment, and reopening its editor starts from that saved value rather than resetting to 0 dB.

* Gain edits are non-destructive: they affect playback and waveform display in the editor only; the original library audio file is not modified or uploaded. No backend route or API contract was changed.

* Files changed:

  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.css`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.spec.ts`
  - `RAPPORT_IA_MODELE.md`

* Added tests covering no-playback range selection, opening/applying/reopening the range gain editor with its saved value, visible waveform amplitude changes, and Web Audio gain scheduling. Existing editor tests continue to cover seeking and playback.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**15 tests passed**);
  - `npm run build` completed successfully.

* Manual browser verification is still required with a real library track, including checking master gain, right-click range editing, and playback across gain-range boundaries.

**Log -> 01/12/2026**
--------------------

**Selected-range fade in and fade out**
--------------------------------------

* Added Fade in and Fade out checkboxes to the existing right-click selected-range editor. Each fade spans the selected interval; if both are enabled, fade-in occupies the first half and fade-out the second half.

* The fade envelope is applied only to the selected time range and composes with its dB adjustment and the master track gain. Playback gain automation and waveform peak rendering both reflect the fades. The selected range retains its fade settings when the context menu is reopened, and edits remain non-destructive to the stored library audio.

* Files changed:

  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.css`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.spec.ts`
  - `RAPPORT_IA_MODELE.md`

* Updated editor tests to verify fade selection and persistence, waveform amplitude changes across the fade, Web Audio gain automation, and that selecting an area does not begin playback.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**15 tests passed**);
  - `npm run build` completed successfully.

* Manual browser verification remains outstanding with a real track, especially listening across fade boundaries and confirming right-click editing in the target browser.

**Log -> 01/12/2026**
--------------------

**Selection dismissal and reversible audio edits**
--------------------------------------------------

* Added left-click dismissal for the current waveform range when clicking elsewhere in the page. Clicks on the waveform and inside its range-effects menu preserve the selection so seeking and editing still work.

* Added three editor controls: **Revert all changes** returns master and range gain/fade settings to neutral; **Undo last change** walks back committed edits one by one; and **Redo last undo** reapplies undone edits. Reset-all is itself undoable, and a new edit clears the redo history. Master-slider gestures are recorded as one change, while each applied range-effects update is a separate change.

* The edit history is local to the currently loaded track and is cleared when switching tracks. Changes remain playback-only and do not modify the source audio in the library.

* Files changed:

  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.css`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.spec.ts`
  - `RAPPORT_IA_MODELE.md`

* Updated editor tests to verify outside-click deselection, preserving selection within the range menu, undo/redo, and undoing/redoing the reset-all action.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**15 tests passed**);
  - `npm run build` completed successfully.

* Manual browser verification remains necessary for mouse selection behavior and repeated undo/redo using actual track playback.

* Follow-up visibility adjustment: moved the three history buttons directly below the library selector so they are visible as soon as the library loads, even before a track is selected, while its audio is loading, or if waveform decoding fails. They remain disabled when there are no edits to operate on. Added a UI test that asserts all three labels appear before track selection.

**Selected-range playback**
--------------------------

* Made the editor’s Play control selection-aware. When a waveform range is selected, Play starts at its beginning and pauses at its end; Play/Pause can pause and resume within that range. The UI labels the action as **Play selection** or **Resume selection** as appropriate. With no selection, existing full-track playback behavior is unchanged.

* The active playback boundary is held separately from the visible selection, so clicking elsewhere to dismiss the selection does not cause playback to run past the selected range. Playback still uses the original library file without modifying it.

* Files changed:

  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.spec.ts`
  - `RAPPORT_IA_MODELE.md`

* Added a test verifying playback begins at the selected start, continues before the endpoint, then pauses and clamps exactly at the selected end.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**16 tests passed**);
  - `npm run build` completed successfully.

* Manual verification with an actual audio file remains outstanding.

**Selected-section progress and replay**
---------------------------------------

* Changed waveform playback progress coloring to begin at the selected section’s start and advance only through that section, rather than coloring from the beginning of the whole track. When playback reaches the end, the selected section remains highlighted and the Play section button remains available.

* Clicking Play section again after completion restarts at the selected section’s beginning. The section button no longer clears the selection when clicked; other outside clicks still dismiss it.

* Updated the existing selected-range playback test to assert progress color boundaries and repeat playback from the section start after it has completed.

* Verification performed:

  - `npm test` passed in `frontend-starter` (**16 tests passed**);
  - `npm run build` completed successfully.

* Manual listening verification with a real library track remains outstanding.

**Waveform clicks constrained to the active section**
-----------------------------------------------------

* During selected-section playback, clicking before the section now seeks to its start, while clicking at or beyond its end clamps to the end and pauses playback. Clicks within the active section continue to seek normally, so waveform clicks can no longer clear the section boundary and continue playback through the rest of the track.

* Added coverage for both boundary clicks while a section is playing. No API or source-audio changes were made.

* Verification performed:

  - Audio editor tests passed (**5 tests**);
  - `npm run build` completed successfully.

**Log -> 14/12/2026**
--------------------

**English/French application language selection**
------------------------------------------------

* Added a Language menu beside the logout action. Selecting English or French stores the preference in `localStorage` (`gpc_language`), updates the document language, and reloads the application when the choice changes.

* Added a shared translation service and Angular pipe, then localized the navigation, authentication and profile pages, library, classical audio editor, gesture editor, status messages, validation messages, and common API errors. User-provided track names and metadata remain unchanged. The language service also supplies the matching date/number locale.

* Added unit coverage for English defaults, French translation, storage persistence across service initialization, and unchanged fallback text. Updated a library test to expect the default English rendering for a French API error.

* Files changed:

  - `frontend-starter/src/index.html`
  - `frontend-starter/src/app/shared/services/language.service.ts`
  - `frontend-starter/src/app/shared/services/language.service.spec.ts`
  - `frontend-starter/src/app/shared/pipes/translate.pipe.ts`
  - `frontend-starter/src/app/components/app/app.ts`
  - `frontend-starter/src/app/components/app/app.html`
  - `frontend-starter/src/app/components/app/app.css`
  - `frontend-starter/src/app/components/login-page/login-page.html`
  - `frontend-starter/src/app/components/profile-page/profile-page.html`
  - `frontend-starter/src/app/components/register-page/register-page.html`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.html`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.ts`
  - `frontend-starter/src/app/components/tracks-page/tracks-page.spec.ts`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.html`
  - `frontend-starter/src/app/components/audio-editor/audio-editor.ts`
  - `frontend-starter/src/app/components/gesture-audio-editor/gesture-audio-editor.html`
  - `frontend-starter/src/app/components/gesture-audio-editor/gesture-audio-editor.ts`
  - `RAPPORT_IA_MODELE.md`

* Verification performed:

  - `npm test` passed in `frontend-starter` (**28 tests passed**);
  - `npm run build` completed successfully;
  - `git diff --check` completed successfully.

* Manual browser verification of switching languages and refreshing on both desktop and mobile layouts remains outstanding.

**Movable selected-range effects panel**
---------------------------------------

* Added a draggable header to the selected-range effects panel. Dragging the header repositions the panel within the browser viewport while leaving its gain and fade controls interactive. The panel remains positioned at the right-click location when first opened.

* Added an editor test that drags the panel to a new position and verifies its rendered coordinates.

* Verification performed:

  - Audio editor tests passed (**5 tests**);
  - `npm run build` completed successfully.

**Manual waveform seeking without autoplay**
--------------------------------------------

* Changed waveform clicks and keyboard seeking so they only update the playback position when audio is paused. Playback now starts only when the Play control is pressed; if playback is already active, seeking continues from the new position. Updated the editor note to make this behavior explicit.

* Updated the audio editor test to verify that seeking while paused does not call `play()`, that pressing Play starts from the chosen time, and that seeking during playback continues without a second play request.

* Verification performed:

  - Audio editor tests passed (**5 tests**);
  - `npm run build` completed successfully.

**Selected-range effects panel drag fix**
----------------------------------------

* Changed panel dragging to start from its header and track pointer movement and release at the document level. This keeps the panel moving when the pointer leaves the header during a drag; movement is constrained to the viewport, and pointer cancellation also ends the drag.

* Updated the drag test to dispatch pointer events through the header and document, verifying the panel position changes and drag state clears on release.

* Verification performed:

  - Focused audio editor tests passed (**5 tests**);
  - Full frontend test suite passed (**16 tests**);
  - `npm run build` completed successfully;
  - `git diff --check` completed without errors.

* Manual drag verification in a browser remains outstanding.

**Readable classical audio editor instructions**
-----------------------------------------------

* Replaced the single paragraph below the classical editor with three clearly separated instruction groups: waveform controls, selected-area effects, and change-history buttons. Nested bullets explain the selected-range dB and fade options.

* Updated the instructions styling with spacing, headings, and semantic lists. No editor behavior changed.

* Verification performed:

  - Full frontend test suite passed (**22 tests**);
  - `npm run build` completed successfully;
  - `git diff --check` completed without errors.

**Toggleable waveform instructions popover**
--------------------------------------------

* Moved the instruction groups into a popover opened by an **Instructions** button at the bottom-right of the waveform panel. Clicking the button toggles the popover, and its expanded state is exposed to assistive technology.

* Added coverage for opening and closing the instructions from the button.

* Verification performed:

  - Full frontend test suite passed (**22 tests**);
  - `npm run build` completed successfully;
  - `git diff --check` completed without errors.

* Manual browser layout verification remains outstanding.

**Log -> 14/12/2026**
--------------------

**Language menu flags and navigation alignment**
-----------------------------------------------

* Adjusted desktop navigation spacing so the primary links sit immediately to the left of the Logout and Language actions.

* Added small English and French flag images at the far right of their respective language menu options. Copied the supplied flag files into `frontend-starter/public` so Angular serves and includes them in production builds; the original supplied files were left untouched.

* Reduced the displayed flag dimensions to 22 × 12 pixels after the initial size obscured the language menu.

* Files changed:

  - `frontend-starter/src/app/components/app/app.css`
  - `frontend-starter/src/app/components/app/app.html`
  - `frontend-starter/public/English_Lang_Flag.png`
  - `frontend-starter/public/French_Lang_Flag.png`
  - `RAPPORT_IA_MODELE.md`

* Verification performed:

  - `npm run build` completed successfully and emitted both flag assets;
  - `git diff --check` completed without errors.

**Brand tagline spacing**
------------------------

* Added a visible space between the **Guitar Practice Cloud** brand and its tagline in the main header.

* File changed: `frontend-starter/src/app/components/app/app.html`.

**Position Save Audio with edit history**
-----------------------------------------

* Moved the **Save Audio** button into the edit-history row, after Revert all changes, Undo last change, and Redo last undo. It aligns to the row’s right edge and stays disabled until an audio track is ready.

* Added a component assertion for the button’s placement.

* Verification performed:

  - Full frontend test suite passed (**26 tests**);
  - `npm run build` completed successfully.

**Save Audio panel instructions**
-------------------------------

* Added a **Save Audio Waveform** section to the editor instructions, including an italic note that the guidance is also available in the Save Audio panel. Added concise save-option and panel-closing instructions inside that dialog as well.

* Added checks that the guidance appears in both places and that clicking outside the panel closes it.

* Verification performed:

  - Full frontend test suite passed (**26 tests**);
  - `npm run build` completed successfully.

**Saving edited audio to the library**
--------------------------------------

* Added a **Save Audio** dialog with separate-track and replace-original choices. A separate track requires a name and accepts an optional cover image; replacing audio retains the selected track’s title and cover.

* Rendered the current master gain, selected-range gain and fades, and distortion through an offline Web Audio graph, then encoded the result as 16-bit PCM WAV. New tracks use the existing upload API; replacing audio uses a new owner-checked `PUT /api/tracks/:id/audio` endpoint. Updated `API_CONTRACT.md`.

* Added coverage for WAV encoding, both save workflows, upload metadata, ownership checks, original track metadata retention, and route validation.

* Verification performed:

  - Frontend tests passed (**26 tests**);
  - Backend tests passed (**11 tests**);
  - `npm run build` completed successfully;
  - `git diff --check` completed without errors.

* WAV output is subject to the backend’s existing 25 MB file limit. Manual browser and audio-listening verification remain outstanding.

**Display instructions below the waveform**
-------------------------------------------

* Changed the Instructions panel from an overlay above its button to a normal-flow panel below the waveform controls. It now expands the page content instead of covering the waveform.

* Verification performed:

  - Full frontend test suite passed (**22 tests**);
  - `npm run build` completed successfully;
  - `git diff --check` completed without errors.

* Manual browser layout verification remains outstanding.
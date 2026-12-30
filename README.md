# Remote Role Studio — local MVP 0.2

Profile-driven US-remote job discovery, resume preparation and reviewed browser autofill. Independent local application; it does not submit job applications.

## Update an existing installation (v0.1 -> v0.2)

1. Stop the old application with Ctrl+C. Back up the entire old project, including its hidden .env and data folder.
2. Extract the v0.2 ZIP to a **new** folder. Copy the old project's **data** folder and **.env** file, if present, into the new folder. Do not copy old source files over the update. If the old data folder does not exist, start fresh.
3. Double-click start-windows.bat. The database automatically migrates the old profile, answers, jobs, statuses and drafts into profile 1. Verify your data before deleting the old backup.
4. Open http://127.0.0.1:8765 and refresh the tab (Ctrl+F5).
5. In chrome://extensions, remove the old unpacked extension, or load the new extension directory using Load unpacked. Removing the old extension clears its manually imported browser data; the local dashboard database is unaffected. Reload the local dashboard after installing the new extension. Export/import a profile again if you use manual mode.

The project requires Python 3.10+ and Chrome. Python is available at https://www.python.org/downloads/windows/. No Node.js, VPS, Docker, database server or npm installation is required for normal use. Keep the terminal open.

## New profile-driven discovery workflow

1. Candidate profiles: use + New profile to create additional applicant profiles or search variants. Each owns its verified applicant information, master resume, skills, saved answers, job status and drafts. Add the applicant's actual first and last name before applying. Never use another person's profile without their authorization or misrepresent identity or qualifications.
2. Discover jobs: click Search jobs. Choose the profile you want to use. The dialog defaults to its target job titles and search keywords (or saved skills).
3. Choose titles, skills/discovery keywords, required/excluded keywords, company names, publication age, experience level, employment type, industry, minimum annual salary and API source. US remote only is fixed. The up-to-eight title/skill alternatives are OR discovery seeds; required and excluded terms and company filters are validated locally. Required terms are AND. Companies are OR. Minimum salary uses known annual USD minimums; missing salaries are excluded when this filter is set. JSearch experience level uses job-title hints; Jobicy has native level filtering. JSearch ordering is provider-defined; Jobicy supports newest and relevance.
4. Find jobs starts a fresh provider cursor traversal (not a re-display of everything saved in SQLite). Jobicy retrieves up to 15 per provider request; JSearch one page of up to 10. The app rotates across keyword queries/sources as needed. Each page stores only matching remote results, deduplicates the session, and displays results immediately. Exact provider IDs and listing URLs are deduplicated; distinct cross-source URLs can still represent the same vacancy.
5. Scroll near the bottom, or click Load more jobs. The next request uses the SAME profile, parameters and cursor state. A failed request does not advance the cursor. Filters or profile changes require a new search; changing an editing profile does not change the current results. When the provider exhausts the cursor, loading stops. For fairness/cost control, each session is limited to 24 successful provider page requests. No background search loop runs while you are away.
6. If a fresh query returns the same listings, the source has not necessarily published anything newer. Select Hide jobs already discovered with this profile to exclude previously seen jobs; load next pages if a batch has no newly matching results.
7. Select any job row to see the description and profile-specific matched skill keywords in the detail pane. Each row has a Save and Apply button. The profile job library retains previously discovered jobs and tracks statuses independently for each applicant profile.

## Apply with the correct profile

When you click Apply, the backend verifies the job belongs to that discovery session/profile, prepares a minimal profile snapshot (contact fields and approved professional answers), and sends it to the updated Chrome extension if installed. The extension opens the listing/application in a new browser tab and associates that **specific tab** with that exact profile. Changing profiles in the dashboard, or opening another application with a different profile, does not switch the first tab's profile.

- JSearch uses a direct employer URL when the provider explicitly identifies one; otherwise its application or listing link is used. Jobicy returns its listing URL and may redirect to the employer. No promise every link is a direct ATS form.
- If the bridge is unavailable, the local dashboard shows a manual handoff dialog with the correct applicant name, the application link and an export for that specific profile. Import that JSON into the extension while on the application tab. Do not use a stale manually imported profile.
- The automatic bridge works only at the default localhost/127.0.0.1 port 8765. Custom ports require manual export/import.
- Open the extension on the application tab: it displays the bound applicant and job. Verify the destination after a redirect to another hostname. Select Preview fields, review, deselect unwanted fields and click Fill selected fields. Never auto-submits, does not overwrite populated fields, and skips sensitive/legal/demographic/consent answers. Review everything before submitting. The user must explicitly mark a job Applied after actual submission.
- Chrome stores bound tab snapshots in extension session storage (cleared when the tab closes or the browser/extension restarts), so reopen using Apply after a restart. Manual imported profiles are kept in browser local storage until cleared.
- For legitimate resume preparation, click Tailor resume in the job detail pane; the correct profile is selected and the original discovery binding validated by the backend. Drafts are stored separately per profile.
- Chrome extension supports simple text inputs, textareas and exact-value selects. Cross-origin iframes, file attachments, complex custom fields and multipage ATS adapters remain unimplemented. Test the synthetic form at http://127.0.0.1:8765/test-form.html first and use manual entry for unsupported fields. No data is sent by the sample form.

## Optional API keys and provider behavior

Copy .env.example to .env if you do not already have a config file. Use your own keys, keep them private:

```
OPENAI_API_KEY=your_key
OPENAI_MODEL=gpt-6.1-terra
JSEARCH_API_KEY=your_key
```

- Jobicy: https://github.com/Jobicy/remote-jobs-api (no key). Public feed spans recent listings, and uses cursor pagination; honors the source's geographic filter. Jobicy offers recent jobs rather than unlimited historical queries.
- JSearch: https://www.openwebninja.com/api/jsearch (optional key). Search v2 uses cursor pagination and explicit remote/US filters; each page uses provider credits. Broader searches may consume more credits. Both sources mode requires JSearch configuration.
- OpenAI: https://platform.openai.com/api-keys. Configure only if you want AI resume/answer drafting. Check your account's model availability and limits.
- OpenAI receives the relevant professional information and job description only when you choose Generate; discovery sends chosen keywords/filters, not applicant contact details or resume. Search API terms, rate limits, and live responses apply. The free or paid plans are managed independently by the provider. No paid API calls were made in development.
- Job discovery and application links must be checked for actual availability, state-specific remote eligibility, and employer instructions. Respect provider data use restrictions. No expiration monitor exists yet.

## Resume workflow

Select a profile, import TXT or DOCX text (or paste PDF text), save verified resume and notes. In the studio, edit the draft, export DOCX, or print/save to PDF. OpenAI responses are drafts; no model magically verifies claims or credentials.

## Local security and storage

The server binds to 127.0.0.1 and uses a per-run workspace token. Do not expose it online. SQLite is ordinary unencrypted local storage; protect it with OS access controls, device encryption and private backups. Do not store government IDs, passwords, demographic/medical/financial or legal screening answers in profiles or the answer library. The extension's localhost bridge receives a per-application minimal snapshot only when Apply is clicked, and only for the default local dashboard. No application data or API key is submitted by the extension. The provider link is an external website; verify where you are going.

## Development status / testing

Automated checks:
- Ten Python tests (includes workbook-style DB migration, profile isolation, mocked Jobicy/JSearch cursor pages, duplicate removal, new-only filtering, salary/remote checks, failed request cursor preservation, HTTP API, mismatched profile rejection, direct-link selection, AI mocks, DOCX).
- JavaScript matching test and worker handoff test (two separate tab/profile snapshots; cleanup and local origin guard).
- JavaScript syntax and dashboard ID references.

Run:
```
python -m unittest discover -s tests -v
node tests/test_extension.js
node tests/test_handoff.js
```
Node is required only for tests.

Not yet verified: actual live API calls/keys, real Chrome extension installation and handoff, visual layout in a live browser (no working Chromium in development environment), Windows startup/data migration on your computer, real ATS forms. Provider documentation was used to implement cursor features; actual API responses may differ. This version is a testable MVP rather than finished product.

Version 0.2.0

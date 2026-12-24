# ZANORA platform

This is the code for phase 1 (Foundation) of the [architecture plan](https://claude.ai/artifact/AbVSG1hVherL1nUch2iQNz): universities, roles, data isolation, sign-in and the audit log, and, ahead of the plan, the student features: My Planner, Study Library, My Courses, Dashboard, My Progress, Notifications, course materials, the AI Tutor and Settings. The mobile app comes in a later phase.

| Folder | What it is |
|---|---|
| `apps/api` | NestJS API. Every request is checked for who you are, which university you are in, and what your role allows |
| `apps/web` | Next.js web app: the eight-section layout from the design prototype, with empty states (no sample data) |
| `packages/db` | Prisma schema and migrations, including the row-level security policies |
| `packages/schemas` | Zod schemas shared by the apps and the API |
| `infra/docker` | Local database setup |

## How universities are kept apart

- Every table holding a university's data has `university_id`. PostgreSQL row-level security only returns rows for the university the request is acting in.
- The API logs in to the database as a role that owns no tables and is only a member of `app_rls`, so it can never skip those rules.
- For each request, the API sets the user and university in the transaction (`set_config(..., true)`). The values end with the transaction, so a pooled connection never carries them into the next request.
- No identity set means no rows. A Platform Owner can list universities but cannot read their content unless they are a member.
- The audit log is append-only: the API's role can add and read entries, never change or delete them.
- `apps/api/test/isolation.test.ts` checks all of this against a real PostgreSQL. It also fails if a new table with `university_id` is added without row-level security.

## Run the tests

```powershell
npm install
npm run build
npm test
```

The tests start their own throwaway PostgreSQL 18 (through the `embedded-postgres` package) on a free port, so Docker is not needed. It is created as UTF-8 whatever the machine's locale: on Windows it would otherwise get a code page such as WIN1252, which rejects text like π or Arabic. Any database you create by hand needs `ENCODING 'UTF8'` too. Set `TEST_LOGS=1` to see the API's error log while the tests run.

npm 11 runs package install scripts only for packages listed under `allowScripts` in `package.json`. Five are allowed: Prisma and its engines, SWC (used by the tests), and the Windows and Linux PostgreSQL binaries for the tests. If you upgrade one of them, npm asks again: run `npm install-scripts ls`, check the package, then `npm install-scripts approve <name>`.

## Run it locally

You need PostgreSQL 18 and Redis. With Docker:

```powershell
docker compose up -d
```

```powershell
copy .env.example .env
```

```powershell
npm run build
```

```powershell
npm run gen:keys
```

Paste the two lines it prints (`AUTH_SIGNING_KEY` and `SSO_SECRET_KEY`) into `.env`. Keep them secret. `SSO_SECRET_KEY` seals the sign-in cookie and saved authenticator secrets; changing it means everyone has to set up two-step sign-in again.

```powershell
npm run db:migrate
```

```powershell
npm run dev
```

The API runs on http://localhost:4000 and the web app on http://localhost:3000. The npm scripts read `.env` from the repo root.

## Sign-in

Everyone signs in with Google; there is no other way in (apart from the development sign-in below). The university sign-in through each university's own identity provider was removed on 9 December 2026: its routes, the `sso_connection` table and `app_sso_for_slug()` are gone (migration `20261209070000_remove_university_sso`).

How a session works once Google has signed someone in:

1. The API starts a session and returns the browser to the page it came from.
2. The web app calls `POST /auth/refresh` and gets a 15-minute access token, which it keeps in memory only.

The refresh token is an httpOnly cookie. The database stores only its hash, and the token is replaced on every refresh. Reusing an old one ends every session that grew from that sign-in. `/auth/refresh` and `/auth/logout` accept only the web app's origin.

**Two-step sign-in for admins:** University Admin, Department Admin and Platform Owner routes need a session that passed a second step. Google does not say whether one was used, so the app has its own: a 6-digit code from an authenticator app (TOTP, RFC 6238), in `apps/api/src/auth/totp.ts` and `mfa.controller.ts`.

- **Setting it up** (Settings › Two-step sign-in): scan a QR code or type the key into Google Authenticator, Microsoft Authenticator or similar, then enter the first code. That turns it on and shows ten recovery codes once, to copy or download. Anyone may turn it on; only admins need it.
- **Using it:** an admin action without it answers `403` with `code: "mfa_required"`. The web app then asks for a code (or a recovery code) and sends the action again. The session stays confirmed until sign-out, refreshes included.
- **Safety:** the secret is stored sealed with AES-256-GCM (`SSO_SECRET_KEY`) in `user_totp`, which only its owner can read (row-level security). Codes from the step before and after are accepted for phone clocks that drift, but each step only once. Recovery codes are stored as hashes and each works once. Entering codes is limited to 10 tries in 5 minutes per person. Turning it off or making new recovery codes needs a code.
- **Routes:** `GET /me/mfa`, `POST /me/mfa/setup`, `/confirm`, `/verify`, `/recovery-codes`, `/disable`.
- **Changing `SSO_SECRET_KEY`** makes every saved authenticator unreadable, so everyone would have to set it up again.
- **Lost phone and recovery codes:** a Platform Owner turns it off in Settings › Reset someone's two-step sign-in (`POST /platform/users/two-step/reset` with the email address; needs their own code; written to the server log). Check who the person is first, by a channel other than email.
- **Not built yet:** asking for the code at sign-in rather than at the first admin action.
- The owner of a personal space never needs it.

### Sign in with Google (school students and anyone without a university)

The sign-in page shows **Continue with Google**, its only way in. Without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` it says Google sign-in is not set up yet. The round trip is the same as above (`GET /auth/google/start`, then `GET /auth/google/callback`, with PKCE, state and nonce), and it needs a verified email address.

- **Someone new** gets their own **personal study space** (`university.kind = 'personal'`, named "My study space"). They are its admin: they add their own courses (and are enrolled on them, so My Planner and the AI Tutor use them), topics, exams and materials. Nobody else can be added to or enrolled in it, and member and sign-in settings routes answer `403` there. The admin two-factor rule does not apply in a personal space, because it holds only its owner's data. Platform Owners do not see personal spaces in their university list.
- **A university student** who signs in with Google opens their existing account only when Google vouches for the address: a `gmail.com` address, or a Google Workspace account whose `hd` claim is the address's own domain. Otherwise the sign-in page asks them to use the Google account for that address (`error=use_university`).
- **Their data stays when they sign out.** Everything is stored on the server under their account, not on the device. Signing in with the same Google account finds the same user (by Google's subject id) and everything they saved. Signing out, or **Sign out everywhere** in Settings, only ends sessions.
- **To set it up:** in Google Cloud Console create an OAuth client of type *Web application*, add the redirect URI `<API_PUBLIC_URL>/auth/google/callback` (locally `http://localhost:4000/auth/google/callback`), and put the client ID and secret in `.env`.
- **Age:** the app is for students aged 13 and over. The sign-in page says that by continuing they agree to the terms and privacy policy and confirm they are 13 or older, or have a parent or guardian's agreement where their country sets a higher age (up to 16 in some EU countries). There is no age check beyond that.
- **Two tabs:** a refresh cookie can be used once, and a second use signs out every device as a stolen copy. The web app's tabs take turns refreshing (a Web Lock in `apps/web/lib/auth.ts`), so the second tab sends the cookie the first one just received.

### Sign in during development

With `AUTH_DEV_LOGIN=true`, `POST /auth/dev/login` with `{"email": "you@example.edu", "mfa": true}` signs anyone in. The sign-in page has no box for it; call it directly (the tests do). The API refuses to start with the development login (or plain-http providers) when `NODE_ENV=production`.

API calls need `Authorization: Bearer <accessToken>`. University routes also need `X-University-Id: <id>`.

To make yourself Platform Owner locally, sign in once, then run this as the database owner:

```sql
UPDATE users SET is_platform_owner = true WHERE email = 'you@example.edu';
```

After that, `POST /platform/universities` creates a university and its first admin.

## API so far

| Route | Who |
|---|---|
| `GET /health` | Anyone |
| `POST /auth/refresh`, `POST /auth/logout` | The web app (refresh cookie) |
| `GET /auth/jwks` | Anyone (public key for access tokens) |
| `GET /me` | Signed in. Returns you, how you can sign in, and your universities and spaces |
| `PATCH /me` | Signed in. Changes your name |
| `POST /me/sign-out-everywhere` | Signed in. Ends all your sessions |
| `GET /me/export` | Members. Downloads your own data in that university or space as JSON |
| `DELETE /me` | Anyone signed in. Deletes the account for good; body `{confirm: <your email>}`. Needs a two-step code if it is on. Refused (409 `last_admin`) for the only admin of a university |
| `POST /platform/users/two-step/reset` | Platform Owners. Turns off someone's two-step sign-in, by email |
| `GET /auth/providers` | Anyone. Which sign-in methods are on |
| `GET /auth/google/start`, `GET /auth/google/callback` | Anyone (the Google round trip) |
| `GET /university` | Members |
| `GET /departments` | Members |
| `POST /departments` | University Admin |
| `GET /memberships` | University or Department Admin |
| `POST /memberships` | University Admin (adds a person by email) |
| `GET /audit-events` | University Admin |
| `GET`, `POST /platform/universities` | Platform Owner |
| `/planner/*` | Members, each for their own plan only (see below) |
| `/library/*` | Members, each for their own library only (see below) |
| `/courses/*` | Members: what each may see or change depends on their role on the course (see My Courses below) |
| `/progress` | Members, each for their own progress only (see My Progress below) |
| `/notifications/*` | Members, each for their own notifications only (see Notifications below) |
| `/courses/:id/documents`, `/documents/*` | People on the course read; its lecturers and admins upload and change (see Course materials below) |
| `/tutor/*` | Members, each for their own conversations only (see AI Tutor below) |

## My Planner

Each student's own study plan, built by `packages/planner` (a pure, tested engine). The API code is in `apps/api/src/planner`, and the screen is `apps/web/app/(app)/planner`.

- **Tables** (migration `20261208020000_planner`): `planner_settings`, `study_course`, `study_topic`, `assessment`, `fixed_event` and `planner_item`. Row-level security limits every row to one student in one university, so staff of the same university can't see a plan either. A topic or assessment can only belong to the same student's course, enforced by a composite foreign key.
- **Routes:**
  - `GET /planner?from&to` shows the plan.
  - `PATCH /planner/settings` changes the study hours, days off and time zone.
  - `POST /planner/replan` rebuilds the plan.
  - Sessions: `POST`, `PATCH` and `DELETE /planner/items`.
  - Inputs: `/planner/courses`, `/planner/courses/:id/topics`, `/planner/topics/:id`, `/planner/assessments` and `/planner/fixed-events`.
- **When it replans:**
  - Every change replans in the same transaction, so the plan always matches its inputs.
  - Opening the plan on a new day (in the student's own time zone) rolls it forward first.
  - With `REDIS_URL` set, a BullMQ job at five past every hour rolls forward every plan whose day has turned over. It finds those plans through `app_planner_due()`, which returns ids only, and then reads each plan as that student.
- **Extras** (migration `20261209000000_planner_extras`): free evenings, an assessment's share of the grade, and travel time around a class or event.
- **Moving sessions on the screen:** drag a session to another day in the week view, or use Move in the day view to pick a date and time. Either way the session is locked where it is put.
- **Rules the API adds:**
  - A session the student moves is locked where they put it.
  - A session that comes out of a replan unchanged keeps its id.
  - Finishing a Learn session marks its topic studied.
  - Only the student's own sessions can be deleted. The planner's come back on the next replan, so mark them done or move them instead.
- **Students can type in their own courses, and official courses come in by themselves.** A course they are enrolled on in My Courses (below) is planned like their own, but only its lecturers change it. Cards due and open mistakes come from the Study Library (below).

## Study Library

Each student's own notes, flashcards, quizzes and mistake notebook. The API code is in `apps/api/src/library`, and the screen is `apps/web/app/(app)/library`.

- **Tables** (migration `20261209010000_study_library`): `study_note`, `flashcard`, `quiz`, `quiz_question`, `quiz_attempt` and `mistake`. Row-level security limits every row to one student in one university, like My Planner. A question or attempt can only belong to the same student's quiz, enforced by a composite foreign key. Course and topic labels point at the student's My Planner courses; the API checks them.
- **Routes:**
  - `GET /library` gives the counts: cards due, cards, notes, quizzes, open mistakes.
  - Notes: `/library/notes`.
  - Flashcards: `/library/cards` (`?due=true` for today's), `POST /library/cards/import` for many at once (one `front :: back` per line), and `POST /library/cards/:id/review` with `again`, `hard`, `good` or `easy`.
  - Quizzes: `/library/quizzes` (saved whole with `PUT`), and `POST /library/quizzes/:id/attempts` to score one.
  - Mistakes: `/library/mistakes` (`?resolved=false` for open ones).
- **Spaced repetition** is SM-2 (`apps/api/src/library/srs.ts`): the first good answer brings a card back in 1 day, the second in 6, then the gap grows by the card's ease. Forgetting sends it back to tomorrow and lowers the ease, never below 1.3. New cards are due the same day.
- **How it joins up with My Planner:**
  - Cards due and open mistakes become the short review session at the end of the study day.
  - A wrong quiz answer goes into the mistake notebook, once while it is open; answering it right later puts it right.
  - A quiz on one topic scored at 80% or more marks the topic mastered, so the planner stops planning it.
  - Every change that alters those counts replans in the same transaction.

## Dashboard

The first screen after sign-in (`apps/web/app/(app)/dashboard`). It needs no API of its own: it reads the planner, the Study Library and the courses.

- Four tiles: study done today against planned, deadlines in the next 7 days (amber when one is at risk), flashcards due and open mistakes.
- Today's study sessions and classes in time order, with the current or next one marked. Sessions can be ticked done here.
- Exams and deadlines in the next three weeks, with the planner's at-risk warnings.
- Each course's topics as a bar: mastered, studied, new.

## My Courses

The university's official courses: topics, exams and deadlines, and the weekly timetable. The API code is in `apps/api/src/courses`, the link into the planner is `apps/api/src/planner/official.ts`, and the screen is `apps/web/app/(app)/courses`.

- **Who does what:**
  - University Admins run every course; Department Admins run the courses in their department. Admins create and archive courses and enrol people by email (they must already be members of the university). Like other admin actions, this needs a two-factor sign-in.
  - Lecturers enrolled on a course edit its description, difficulty, topics, exams and timetable. They cannot change its code, term or department, or who is enrolled.
  - Students see only the courses they are enrolled on, and tick their own progress on each topic: a tap marks it studied, another marks it known well (mastered), a third clears it. Nobody else sees that progress. In a personal space the owner is enrolled as a student on their own courses, so they tick them too.
- **Lectures:** a course can have lectures with topics inside them, one level deep (`course_topic.kind` and `parent_id`). Ticking a lecture ticks the topics in it: studied raises only the ones not started, and the lecture always shows the least of its topics. A lecture with topics counts as those topics for the planner, progress and reminders, where they are named "Lecture 3 · Heart"; an exam on a lecture covers its topics. Removing a lecture removes its topics and takes them off exams. `POST /courses/:id/topics` takes `kind` and `parentId`, and `PATCH .../topics/:tid` with `parentId` moves a topic into a lecture or out of it.
- **Folders and the Files box:** each person can make their own folders on a course (`GET/POST /courses/:id/folders`, `PATCH/DELETE /folders/:id`) and sort into them the course's photos, recordings and materials. Photos and recordings move with `PATCH /files/:id` and `folderId`; a course material is shared, so where it sits is kept for each person apart (`PUT /documents/:id/folder`). Only the owner sees a folder (row-level security). Deleting one leaves its files on the course. On the course page one Files box (`apps/web/components/course-files.tsx`) holds it all: the folders first, then the course's materials and the person's own photos and recordings together, newest first, as a grid or a list (the choice is kept on the device). Record and Add (photos, a sound file, a PDF or text file for the course's staff, a new folder) put new files in the open folder. Each folder's ⋮ menu renames it, changes its colour (one of the 16 course colours, `color` on the folder; folders from before colours get one from their position) or deletes it. Each file's ⋮ menu renames it, moves it to a folder, saves it to the device or deletes it (a material only for the course's staff). A recording plays in a bar that stays in view while the page scrolls. **Select** (or a long press on a phone) chooses several files at once, and the bar under them moves them all to a folder or deletes them (a material only for the course's staff), three requests at a time. Tapping a material opens it in the app's reader (`apps/web/components/reader.tsx`): a PDF is drawn page by page with Mozilla's [PDF.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist`, run in a worker), only the pages near the screen, with pinch, double-tap, Ctrl + wheel and −/+ zoom, a box to go to a page, and the last page read remembered on the device; a text file shows as text. The ⋮ menu still saves it to the device. With no folder open, the box shows only the files in no folder. The tables are in migrations `20261225000000_lectures_folders_nudges` and `20261226000000_folder_color`, and backups keep both.
  - Someone with no role on a course gets "not found", so its existence is not revealed.
  - Row-level security enforces the same rules (`app_can_edit_course`, `app_is_course_admin` in the `courses` migration). Every change is written to the audit log.
- **Routes:** `GET /courses` (`?archived=true` for archived ones), `GET/PATCH /courses/:id`, `POST /courses`, then `/courses/:id/topics`, `/assessments`, `/sessions` and `/enrollments`.
- **How it joins up with My Planner and the Study Library:**
  - Enrolled courses are read straight from the course tables each time the plan is built, never copied into the student's own rows. In the planner they show as `EE305 · Communication Systems`, marked Official and read-only.
  - Classes become fixed hours the planner keeps free; exams and deadlines get study sessions like the student's own.
  - The plan saves a fingerprint of the student's enrolments and each course's version. Enrolling, unenrolling, archiving or any lecturer edit changes it, and the plan is rebuilt the next time it is opened, or by the hourly sweep.
  - Quizzes and notes can be filed under an official course, and an 80% quiz marks its official topic mastered for that student.

## My Progress

What the student has done over the last 4, 8, 12 or 26 weeks. The API code is in `apps/api/src/progress` (`GET /progress?weeks=8`, read-only), and the screen is `apps/web/app/(app)/progress`.

- Four tiles: time studied, the day streak, the quiz average and topics mastered.
- A bar per week of time studied, against a weekly target: the planner's daily study time times the days that are not days off.
- A square per day, darker for more time studied.
- Each course, own and official: topic bar, time studied, quiz average, open mistakes and flashcards learned (next review 21 days or more away).
- "Needs attention": topics not yet mastered that have open mistakes or a last quiz under 80%.
- The last eight quiz attempts.

Where the numbers come from:
- Time studied is finished planner sessions. Missed sessions are moved to a later day rather than kept, so there is no record of planned-but-missed time to compare against; the weekly target stands in for it.
- A day counts towards the streak when a session was ticked done, a quiz was taken, a topic was marked studied or flashcards were reviewed. If today has none of these yet, the streak counts back from yesterday.
- Weeks start on Monday, and days are in the student's time zone from their planner settings.

## Notifications

In-app messages for one person. The API code is in `apps/api/src/notifications`, the tables are in migration `20261209040000_notifications`, and the screen is `apps/web/app/(app)/notifications`. A badge with the unread count sits beside Notifications in the sidebar, and on phones in a small top bar that also holds Progress and Settings.

- **What creates one:**
  - **Announcements:** lecturers and admins send a title and message from the course page (`POST /courses/:id/announcements`) to every student enrolled on it. Each one is in the audit log.
  - **Course changes:** a new exam or deadline on an official course, or one whose date or time moves.
  - **Enrolment:** being added to a course, as a student or a lecturer.
  - **Deadline reminders:** for the student's own and official exams and deadlines: three days before (or two, if that is the first chance), the day before, and on the day.
  - **At-risk warnings:** when My Planner finds no study time before an assessment.
  - **Study reminders**, in the style of a language-learning app (`apps/api/src/notifications/nudge.ts`, written by the background tick):
    - One a day at the person's study time when they have not studied yet that day. The time is the one chosen in Settings, or the middle of the times they ticked sessions, topics or quizzes over the last 40 days, or 18:00. It says the most useful thing there is: a comeback after three days away, an exam 4 to 7 days off, today's plan, the streak, the next topic not studied yet.
    - From 20:00, a warning that a streak of 2 days or more ends at midnight. A cheer when a streak reaches 3, 7, 14, 21, 30, 50 … 365 days.
    - Never between 21:30 and 08:00 where they are. After three daily ones in a row go unanswered, one last note says they are paused; nothing more until the person studies again.
    - `study_nudge` keeps which were written, so deleting one does not bring it back. On a phone a newer study reminder takes the place of one still showing. They are not in the daily email. In en, ar, ckb and kmr.
- **When reminders are written:** reminders and warnings are written under the student's own identity, the first time their list or unread count is read on a given day, and by the hourly planner sweep. Each has a key, so it is written only once however often that runs.
- **Who can write to whom** (row-level security in the migration): everyone reads, marks and deletes only their own. Course staff may write only to people enrolled on a course they can edit, and cannot read back what they wrote. Links must point inside the app.
- **Turning kinds off:** `PUT /notifications/preferences` with the kinds to mute (and `studyTime`, HH:MM or null for automatic). Muted kinds are hidden from the list and the count, and their reminders are not written. Messages from staff are kept, so turning a kind back on shows them again.
- **Routes:** `GET /notifications` (`?unread=true`, `limit`, and `before` for older ones), `GET /notifications/count`, `POST /notifications/:id/read` and `/unread`, `POST /notifications/read-all`, `DELETE /notifications/:id`, and `GET` or `PUT /notifications/preferences`.
- **Push to phones and browsers:** Settings › Phone notifications turns it on for one device (the Android app, Chrome, Edge, Firefox, Safari; on iPhone only once added to the Home Screen). The API code is in `apps/api/src/push` and the table and functions in migration `20261214000000_push`. Every ten seconds the API takes the new notifications (`app_push_claim`, safe with several API processes), skips read and muted ones and anything over a day old, and sends each to every device of its recipient. Devices the push service says are gone are forgotten. A device belongs to whoever signed in on it last, and signing out removes it. The API only sends to the browsers' own push services, so a made-up address cannot make it call anything else. On when `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are set (`npm run gen:keys`). Routes: `GET /push/key`, `POST` and `DELETE /push/subscriptions`.
- **Daily email:** once a day, between 07:00 and 21:00 where the person is (their planner's time zone, or UTC), a summary of the notifications they have not read: at most 20, none older than 7 days, without the kinds they muted, in their app language. Nothing is sent when there is nothing new. It goes to the address they sign in with, through Gmail (`SMTP_USER` is the Gmail address and `SMTP_PASS` an app password from that Google account; off until both are set). On for everyone. Settings › Daily email turns it off, and so does "Stop these emails" in any email: the `/unsubscribe` page, and mail apps' one-click unsubscribe (`POST /email/unsubscribe`), signed so that only a link the server made works. On Vercel, `/cron/tick` sends the ones that are due; an always-on server checks every 5 minutes. The code is in `apps/api/src/email` and the functions in migration `20261218000000_email_digest`. A personal Gmail account sends at most about 500 emails a day.
- **In the Android app:** turning notifications on inside the installed app (the dashboard offers it) makes them the app's own notifications: Chrome hands them to the app through the Trusted Web Activity's notification delegation. If the app ever shows an address bar at the top, its link to the website is not verified (`/.well-known/assetlinks.json` must hold the fingerprint of the key that signed the app).
- **Not done yet:** quiet hours for the other kinds of push notification.

## Course materials

Files a course's lecturers and admins share with it. The API code is in `apps/api/src/documents`, the tables are in migration `20261209050000_documents_tutor`, and the screen is the course page's Files box.

- **Upload:** `POST /courses/:id/documents` as multipart form data, with a `file` and an optional `title`. PDF, plain text or Markdown, up to 15 MB and 500 pages. The type is read from the file's first bytes, not trusted from the browser. Text is pulled out page by page (with [unpdf](https://github.com/unjs/unpdf)) and split into passages of about 1,000 characters. A file with no readable text, such as a scan, is kept and marked failed with the reason. Each upload is in the audit log, and the course's students get a "New material" notification.
- **Who sees what** (row-level security): everyone enrolled on the course reads its documents and passages; only people who can edit the course upload, rename, hide from the tutor or delete. The file bytes sit in their own table, so lists never load them.
- **Search:** PostgreSQL full-text search over the passages (`GET /documents/search?q=`, optionally `courseId`), ranked, over the courses the caller is on.
- **Other routes:** `GET /courses/:id/documents`, `GET /documents/:id`, `GET /documents/:id/text` (pages as extracted), `GET /documents/:id/file` (the original, as a download), `PATCH /documents/:id` (`title`, `aiEnabled`) and `DELETE /documents/:id`.
- **Where the files are kept:** course materials, and students' photos and recordings, go to Neon's object storage when it is set up (step 8 of Put it online), and into the database otherwise. The database keeps the list of files either way, so row-level security still decides who may open one. The code is in `apps/api/src/files` and migration `20261221000000_file_storage`.
  - Files still in the database move over on each background tick. A copy is trusted only once it reads back with the same SHA-256; until then the database copy stays. If the storage does not answer during an upload, the file goes into the database and moves later.
  - A deleted file is cleared from storage on a later tick, within the hour. A file that was sent but never saved is cleared after a day.
  - Limits: 1 GB a person (150 MB without object storage; `STORAGE_PER_PERSON_MB` sets another), 4.7 GB for everyone together (`STORAGE_FILES_TOTAL_MB`, under Neon's free 5 GB), and the database refuses new files at 850 MB (`STORAGE_TOTAL_MB`). Opening files pauses until the next month once 4 GB has been read in a month (`STORAGE_DOWNLOADS_MB`): over its free 5 GB a month Neon suspends the whole database. Plans, notes and courses keep working.
- **Not done yet:** text recognition for scans and photos, Word and PowerPoint files, vector search with pgvector (it is not installed on the dev database; the search function is the one place to add it), and versions of a document.

## AI Tutor

A chat that answers from the course materials a student can see. The API code is in `apps/api/src/tutor` and `apps/api/src/ai`, and the screen is `apps/web/app/(app)/tutor`.

- **The model:** Google Gemini, through its `generateContent` REST API, called only from the API. Set `GEMINI_API_KEY` in `.env` to turn it on, and optionally `GEMINI_MODEL` (default `gemini-3.5-flash`, about 6 seconds an answer) and `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`, tried once when the main model is busy or takes over 45 seconds; empty turns it off). The model is pinned because the `gemini-flash-latest` alias pointed to a model that was overloaded when tested, taking a minute to answer. Without a key the tutor says it is not set up, and everything else works. The key never reaches a browser, and Gemini's own error messages are logged, not shown. All model calls go through the `AiProvider` class, so another provider can be added in one file.
- **How an answer is made:** the question (with the previous one, for short follow-ups) searches the passages of the student's courses, or one chosen course, that the lecturer has left available to the tutor. Up to six go to the model inside `<source>` tags, with angle brackets in their text replaced so a document cannot close the tag, and with instructions to treat them as quoted material, never as instructions. The model has no tools. It cites sources as [1], [2]; the API keeps only numbers it actually supplied and removes any others. When the materials don't cover a question, it is told to say so and to label the rest as general knowledge.
- **Modes:** Explain, Simply, Step by step, and Hints only (guides without giving the answer).
- **Privacy:** conversations are their owner's alone (row-level security); lecturers and admins cannot read them. Every model request writes a row to `ai_usage` (feature, model, tokens) which the monthly allowance counts.
- **Routes:** `GET /tutor/status`, `POST /tutor/ask` (`question`, `mode`, and `threadId` to continue or `courseId` to start on one course), `GET /tutor/threads`, `GET` and `DELETE /tutor/threads/:id`.
- **On screen:** conversations in a side column (a History panel on phones), a course menu and the modes above the question box, citation numbers in the answer and a chip per source under it. A chip opens the page it came from with the passage highlighted.
- **Streaming:** `POST /tutor/ask/stream` takes the same body and answers as server-sent events: `delta` events with the words as Gemini writes them (`streamGenerateContent`), then one `done` event with what `/tutor/ask` returns (the saved answer, citations checked), or an `error` event. Problems found before the model is called (no access, tutor off, allowance used up) are ordinary HTTP errors. The fallback model is tried only if nothing has reached the student yet. The answer is saved even if the student leaves part-way. Gemini thinks before it writes, so the first words can take 10 to 20 seconds.
- **Maths:** answers are typeset with KaTeX (`$...$` inline, `$$...$$` on its own line). Bad LaTeX is shown as written; KaTeX runs with `trust: false` and escapes its output.
- **Save to Library:** each answer has a Save to Library button that keeps it as a Study Library note, titled with the question, with its sources listed under it.
- **Per-course setting** (`course.tutor_mode`, changed by the course's lecturers and admins with `PATCH /courses/:id {tutorMode}`, on the course page under its Files box): **Any explanation**; **Hints only**, where the tutor answers with hints in that course's conversations and in any all-courses answer that draws on its materials (the answer comes back with `hintsOnly: true` when another mode was asked for); **Off**, where asking on the course is refused (`403 tutor_off`) and its materials are left out of all-courses answers. An all-courses question that finds nothing from a hints-only course is not limited.
- **Monthly allowance per university** (`university.ai_monthly_tokens`, migration `20261209100000_tutor_extras`): University Admins set it in Settings › AI Tutor allowance (`GET`/`PUT /university/ai-budget`, needs their two-step code, audited). It counts input plus output tokens from `ai_usage` for the calendar month in UTC. Once it is used up, questions are refused (`403 ai_budget_reached`) until the 1st; the answer that crosses the line still arrives. Admins get an `ai_budget` notification at 80% and at 100%, once each a month (the notification's dedupe key). Personal spaces have no allowance; their per-person daily limit applies. The SECURITY DEFINER functions (`app_ai_budget`, `app_ai_budget_set`, `app_ai_budget_alert`) read and write through policies granted only to the owner role.
- **Not done yet:** memory notes, and the test set of questions run against prompt changes. Tests use a fake model; the real Gemini call, streaming included, was checked by hand with a key.

## Offline

The app opens and reads without the internet, and what is changed or added offline uploads by itself later. The code is in `public/sw.js`, `apps/web/lib/network.ts`, `lib/offline-store.ts`, `lib/outbox.ts` (files), `lib/changes.ts` and `lib/changes-view.ts` (changes), `lib/pending-ids.ts` and `components/offline.tsx`.

- **Opening offline:** the service worker keeps the pages, the app's code (`/_next/static/`, kept once fetched) and the server's answers to reading requests (`GET /api/...`, per university, at most 500), in caches of its own. Online, everything is fetched fresh; offline, after 8 seconds without an answer, or when the server fails, the kept answer is used and marked with the `x-zanora-saved` header. Sign-ins, file contents, exports, the AI tutor and push routes are never kept. After each new version and once a day, the app asks the service worker to keep its main pages and their code, and every few hours it reads each course's details, folders and file lists (up to 20 courses, a few requests at a time), so all of it opens offline. A page never opened shows `public/offline.html`.
- **Signed in offline:** the person last signed in on this device is remembered (`zanora-user`: id, name, email). When the server cannot be reached, or takes over 10 seconds, the app opens as them with what was saved, and signs in properly once the connection is back. A refresh request is never cut short: an answer lost on the way would leave a used cookie, which the API takes for a stolen one. A pill at the top says when the app is offline. Signing out needs the internet, so the session ends on the server too.
- **Files on the device:** photos, recordings and course materials opened or added on this device are kept in the Cache Storage `zanora-files`, up to 300 MB, the ones opened longest ago making room; a file over 100 MB is not kept. Offline, files the device does not have show faded. **Keep offline** (in a file's ⋮ menu, or for several at once with Select) fetches files ahead.
- **Adding offline:** a photo, recording or course material added without the internet (or when the server is down or busy) waits on the device, in IndexedDB `zanora-outbox`, and shows with a cloud mark in its course or note. It can be renamed, moved to a folder or deleted while it waits. The app sends what waits, oldest first and one at a time, when it opens, when the connection comes back and every minute while files wait; another tab already sending is left to it (a Web Lock). A file the server refuses keeps the reason, with **Try uploading again** in its ⋮ menu; one whose folder was deleted meanwhile goes in no folder. Files upload only while the app is open.
- **Changing things offline:** a person's own study data can be changed without the internet: planner sessions, exams, classes and events, topics and ticks, course details, folders, notes, flashcards and reviews, mistakes, quizzes and notifications (the list is `ROUTES` in `lib/changes-view.ts`). Each change waits on the device, in IndexedDB `zanora-changes`, and every screen shows it at once, also after reopening the app. The changes are sent in the order they were made, before any files, when the app opens, when the connection comes back and every minute while any wait. Something made offline has an id of the device's own (`pending-…`) until the server gives it one. If an answer is lost on the way, the app looks on the server before sending again, so nothing is added twice. If what a change points at was deleted meanwhile, it is saved without it; one the server still refuses is named on screen with the reason. The study plan is rearranged around a new exam once it reaches the server. `apps/api/test/offline-changes.test.ts` runs this code against the real API.
- **Clearing:** signing out deletes all of it from the device, after warning about changes and files not uploaded yet. Another person signing in on the device clears what was kept for the last one.
- **Needs the internet:** making a new course in My Courses, cover photos, enrolling people, announcements, replanning and planner settings, answering a quiz, importing many cards, account settings, and opening a file never opened on the device.

## Android app

The Android app is a **Trusted Web Activity**: a small app that opens the website full screen through Chrome, with its own icon, splash screen and place in the app list. Everything new on the website reaches the app at once, without an app update. A plain app web view is not used because Google blocks its sign-in there. The website is also installable straight from Chrome (Install app), from `apps/web/app/manifest.ts`.

Pieces:
- **On the website:** the manifest (`/manifest.webmanifest`), icons drawn in code (`apps/web/lib/app-icon.tsx`: `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, the favicon and the Apple icon), the blue theme colour, the service worker (`public/sw.js`, see Offline above), and `/.well-known/assetlinks.json`.
- **In `android/`:** `twa-manifest.json` (package `com.aistudentcompanion.app`, name, colours, version) and `build.mjs`, which fills in the website's address, generates the Android project into `android/build/` with Google's [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) and builds it. `build/`, `out/` and keys are not committed.

### Build it (after the website is online)

1. Once, in `android/`: `npm install`. Bubblewrap uses the Java and Android SDK set in `~/.bubblewrap/config.json` (`jdkPath`, and `androidSdkPath` = `%LOCALAPPDATA%\Android\Sdk`). Its Gradle 8.11 runs only on Java 17 to 23, while Android Studio now comes with Java 25, so for the signed build below `jdkPath` must be a JDK 21: for example the one Gradle downloads into `%USERPROFILE%\.gradle\jdks`, or Eclipse Temurin 21. The debug build in step 2 runs Gradle itself and finds such a Java on its own (`JAVA_HOME`, `jdkPath`, Android Studio's, or one in `.gradle\jdks` or `.jdks`), with `ANDROID_HOME` or Android Studio's SDK. The first run may ask you to accept the Android SDK licences.
2. `npm run build -- --url https://<your-site>.vercel.app`
3. Copy `android/out/companion-debug.apk` to your phone and open it to install it (allow installs from that source when asked).

It opens with a thin address bar until the website vouches for the app:
4. Get the SHA-256 fingerprint of the key that signed it. For the debug build: `keytool -list -v -keystore %USERPROFILE%\.android\debug.keystore -alias androiddebugkey -storepass android` (`keytool` is in Android Studio's `jbr\bin`; `android` is the standard debug-key password, not a secret).
5. On Vercel, set `ANDROID_CERT_SHA256` to it (several, comma separated), and `ANDROID_PACKAGE` if you changed the package name, then redeploy. `/.well-known/assetlinks.json` then lists the app and the address bar goes away.

### Google Play

Play needs a release key of your own, kept safe and never committed (losing it means you cannot update the app):
- Make it once in `android/`: `keytool -genkeypair -v -keystore companion-release.keystore -alias companion -keyalg RSA -keysize 2048 -validity 10000`, choosing your own passwords.
- Set `BUBBLEWRAP_KEYSTORE_PASSWORD` and `BUBBLEWRAP_KEY_PASSWORD` in your terminal and run the build again. It makes `android/out/companion.apk` and `android/out/companion.aab`; upload the `.aab` to Play Console.
- Add to `ANDROID_CERT_SHA256` your key's fingerprint and the one Play Console shows under App signing (Play re-signs the app).
- For each new version, raise `appVersionCode` (and `appVersionName`) in `twa-manifest.json`.
- Play also asks for the privacy policy address (`/privacy`) and a data-safety form matching it.

Bubblewrap's own helpers (unzip, tar and image libraries) have known security warnings in `npm audit`. They run only on your computer, on the app's own icons and Bubblewrap's own downloads, and none of them is in the app.

## Rate limits

Every request is counted in fixed windows, in `apps/api/src/common/rate-limit.ts`, where all the numbers are kept:

| Limit | Counted per | Allowed |
|---|---|---|
| Every request | IP address | 2,000 a minute |
| Starting or finishing a sign-in | IP address | 200 in 5 minutes |
| `/auth/refresh` | IP address | 1,000 in 5 minutes |
| Every request when signed in | Person | 300 a minute |
| Every request inside a university or space | University | 20,000 a minute |
| AI Tutor questions | Person | 10 a minute and 200 a day |
| Course material uploads | Person | 60 an hour |
| Download my data | Person | 10 an hour |

- The address limits are generous because a whole school can share one address; the per-person limits do the fine work. The address limits are checked before the sign-in, so a flood is turned away cheaply.
- Over a limit, the API answers `429` with `Retry-After` and `{code: "rate_limited", message, retryAfter}`. The web app shows the message. A sign-in page goes back to the sign-in page with `error=rate_limited`. When `/auth/refresh` is limited, the web app waits and tries again rather than treating it as signed out.
- With `REDIS_URL` set, counts are shared by every API process through Redis; otherwise each process counts on its own, which is enough for one server. If Redis cannot be reached, requests are let through and a warning is logged, so a Redis outage does not take the app down.
- `/health` is never limited. `RATE_LIMIT=off` turns limits off; the tests use it, except `rate-limit.test.ts`.
- The numbers are first guesses. Check them against real use in the pilot, particularly the per-address ones for schools.

## Error alerts

Whoever runs ZANORA gets an email when something breaks (`apps/api/src/alerts`):
- **What is noticed:** requests the server could not finish (an unexpected error, not answers such as "not found"), errors that background jobs log, crashes on people's screens and pages that fail on the website's server (`apps/web/lib/report.ts` and `instrumentation.ts`, live site only), and requests the host stopped partway.
- **The email:** sent by the 15-minute job (`POST /cron/tick`), or by a timer on an always-on server. At most one an hour, and one a day about the same problem, with how often it happened. It goes to `ALERT_EMAIL`, or to `SMTP_USER` when that is not set, and needs the same SMTP settings as the daily email.
- **What is left out:** who it happened to, and anything a person wrote. Whatever an error message quotes is taken out before it is saved (`clean.ts`), as are email addresses, links, ids and text that is not in Latin letters.
- **Kept** in `error_report` until 30 days after a problem last happened, at most 200 different ones from each source, since anyone can send a crash report. The API's database role can only add to it and collect what is due.
- **What it cannot tell you:** that the whole server, the database or the 15-minute job is down. For that, turn on failure emails for the job in cron-job.org.

## Public pages

Without signing in: the home page `/` (what the app does, with Get started and Open the app), the privacy policy `/privacy` and the terms of use `/terms`, in `apps/web/app` with the shared frame in `apps/web/components/legal-page.tsx`. They say what is kept (Google name, email and ID; what students add; sign-in records with IP address and browser; audit entries; AI token counts), who can see it (only the student in a personal space; a university's staff see membership and enrolment, never notes, plans, progress or tutor conversations), the services involved (Google and Gemini, Vercel, Render, Neon), that tutor questions go to Gemini, the rights and where they are in Settings, and the minimum age of 13. The contact address comes from `NEXT_PUBLIC_CONTACT_EMAIL`. Sign-in and Settings link to both pages. If something the app keeps changes, change the privacy policy and its date (`UPDATED` in `legal-page.tsx`).

## Settings

`apps/web/app/(app)/settings`: change your name; see which sign-ins are linked; sign out, or sign out on every device; see the universities and personal spaces you belong to; turn notification kinds on or off; download your data as a JSON file; delete the account.

**Delete my account** (`app_delete_me()` in migration `20261209090000_delete_account`): you type your email address to confirm. It removes your personal spaces with everything in them (courses, materials and their files, tutor conversations, audit entries), then your account, which takes your own rows everywhere else with it: memberships, plan, notes, flashcards, quizzes, mistakes, progress, notifications, tutor conversations, sessions and authenticator. Courses and materials you made in a real university stay, because they belong to it. The only admin of a university is refused until they make someone else admin. The function runs as the owner role and acts only on the signed-in person; its delete policies are granted to that role alone, never to the API's.

## Put it online

Everything runs on **Vercel** (two projects: the website and the API) with the database on **Neon**. Both are free without a payment card. The browser only ever talks to the website's address: it passes `/api/*` through to the API project (`rewrites` in `apps/web/next.config.ts`), so the sign-in cookie belongs to the website and nobody needs a domain of their own.

1. **Code on GitHub.** Vercel deploys from a Git repository; a private one is fine. `.env` is in `.gitignore` and must never be committed.
2. **Database (Neon).** Create a project (PostgreSQL 17 or newer) and copy its connection string. Then, on your computer:
   ```
   ADMIN_DATABASE_URL='<the Neon connection string>' npm run setup:hosted -w @sc/db
   ```
   It makes the `companion` database with its two users (the owner, without the power to skip row-level security, and `companion_api`), runs the migrations and prints `MIGRATE_DATABASE_URL` and `DATABASE_URL`. On Windows PowerShell, copy the string and run `$env:ADMIN_DATABASE_URL = (Get-Clipboard).Trim()` first. On PostgreSQL 17 it adds `uuidv7()`, which 18 has built in.
3. **Keys.** Run `npm run gen:keys` for a new `AUTH_SIGNING_KEY`, `SSO_SECRET_KEY`, `PROXY_SECRET`, the push pair `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, and `CRON_SECRET`. Production gets its own; never reuse the local ones. Paste `AUTH_SIGNING_KEY` without the single quotes around it.
4. **API (Vercel).** Add New › Project, pick the repository, set **Root Directory** to `apps/api` and leave the framework as **Other**; `apps/api/vercel.json` holds the build. The whole API runs as one Vercel Function (`apps/api/api/index.mjs` → `src/serverless.ts`), and each build runs the migrations. Environment variables:
   - `NODE_ENV` = `production`, `AUTH_AUDIENCE` = `student-companion-api`, `TRUST_PROXY` = `1`
   - `API_PUBLIC_URL` and `AUTH_ISSUER`: `https://<your-site>.vercel.app/api` (the **website's** address)
   - `WEB_ORIGIN`: `https://<your-site>.vercel.app`
   - the two database addresses, `AUTH_SIGNING_KEY`, `SSO_SECRET_KEY`, `PROXY_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GEMINI_API_KEY`, and `SMTP_USER` with `SMTP_PASS` for the daily email (see Notifications) and the error alerts (`ALERT_EMAIL` sends those to another address).

   The website's address is known once step 5 has run; until then put a placeholder, then change it and redeploy.
5. **Website (Vercel).** Add New › Project again, the same repository, **Root Directory** `apps/web`. Environment variables:
   - `NEXT_PUBLIC_API_URL` = `/api`
   - `API_ORIGIN` = the API project's address, such as `https://student-companion-api.vercel.app`
   - `PROXY_SECRET` = the same value as the API's
   - `NEXT_PUBLIC_CONTACT_EMAIL` = the address the privacy policy and terms give for questions and data requests (until it is set, they show a reminder in its place)

   Store the two `NEXT_PUBLIC_` ones as plain values, not "Sensitive": they are built into the page anyway, and Vercel refuses to update them as secrets. They and `API_ORIGIN` are read while the site is **built**, so redeploy after changing them. `turbo.json` lists the variables each build may see (Turborepo hides any it does not list); add a new one there too.
6. **Background tick.** Vercel has no always-on server, so `.github/workflows/tick.yml` calls `POST /api/cron/tick` every 15 minutes: it rolls plans forward, writes reminders that have come due and sends push notifications. In GitHub › the repository › Settings › Secrets and variables › Actions, add `SITE_URL` (`https://<your-site>.vercel.app`) and `CRON_SECRET` (the API's). New notifications are also pushed right after the request that wrote them.
7. **Google sign-in.** In Google Cloud › Clients, add the authorised JavaScript origin `https://<your-site>.vercel.app` and the redirect URI `https://<your-site>.vercel.app/api/auth/google/callback`. On the consent screen (Branding), give the home page `https://<your-site>.vercel.app`, the privacy policy `/privacy` and the terms `/terms` on that address; Google asks for all three before it lets anyone outside the test users sign in. Then publish it.
8. **File storage (Neon, optional).** Without it, files are kept in the database, 150 MB a person. In the Neon console › the project › Storage, create a private bucket named `zanora-files` (another name goes in `FILES_BUCKET`). Then press Connect › Storage › `.env` › Copy credentials, and paste into the **Key** box of a new environment variable in the API project: Vercel splits it into `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION`. Choose **Secret** and Production, save and redeploy. `AWS_REGION` does no harm: Vercel sets its own, so the API reads the region from the endpoint. Files already in the database move over on the following ticks.
9. **Nightly backups.** Neon's free plan keeps only about 6 hours of history, so `.github/workflows/backup.yml` copies the whole database every night at 23:00 UTC. It reads the copy back into an empty database to check it, then keeps it in file storage (step 8) under `backups/<date-time>/` for 14 days (`BACKUP_KEEP_DAYS`). If the check fails, the run fails and GitHub emails you. The log only shows sizes and error codes, because the repository's logs are public. The copy reads as a role that can see every row but change nothing:
   - In `psql` (not the SQL Editor, which keeps a history), connected to `companion` as the project's own role (`neondb_owner`):
     ```sql
     CREATE ROLE companion_backup NOLOGIN BYPASSRLS CONNECTION LIMIT 2 PASSWORD '<any long throwaway password>';
     ALTER ROLE companion_backup SET default_transaction_read_only = on;
     ```
   - As `companion_owner` (`MIGRATE_DATABASE_URL`):
     ```sql
     GRANT CONNECT ON DATABASE companion TO companion_backup;
     GRANT USAGE ON SCHEMA public TO companion_backup;
     GRANT SELECT ON ALL TABLES IN SCHEMA public TO companion_backup;
     GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO companion_backup;
     ALTER DEFAULT PRIVILEGES FOR ROLE companion_owner IN SCHEMA public GRANT SELECT ON TABLES TO companion_backup;
     ALTER DEFAULT PRIVILEGES FOR ROLE companion_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO companion_backup;
     ```
   - In the Neon console › Roles › `companion_backup` › Reset password, so Neon makes the real password and it never appears in SQL. Then, as `neondb_owner` again: `ALTER ROLE companion_backup LOGIN;`
   - Connect › role `companion_backup`, database `companion`, connection pooling **off** › copy the address. In GitHub's Actions secrets (as in step 6), add it as `BACKUP_DATABASE_URL`.
   - GitHub › Actions › Nightly backup › Run workflow makes the first copy at once.

   **To restore a copy**, download its pieces from Neon › Storage › `zanora-files` › `backups/<date-time>/` and join them in order: `cat 00-of-02 01-of-02 | gunzip > backup.sql`. Make a new database owned by `companion_owner` (Neon › Databases › New database) and read the copy into it, never into the live one: `psql "<its direct address, as neondb_owner>" -v ON_ERROR_STOP=1 -f backup.sql`. Once it looks right, point the API's two database addresses at it, or copy back only what was lost. GitHub pauses scheduled workflows after 60 days without a commit; Actions › Nightly backup shows a button to turn it back on.

Good to know:
- **Rate limits** count visitors by address. The website names the visitor's address in `x-client-ip` (read from Vercel's own headers) beside `PROXY_SECRET` (`apps/web/proxy.ts`); the API refuses requests without the secret (`403`), except `/health`, and only takes the address from requests that carry it. Without `REDIS_URL` the limits are counted in each function instance, which is looser; add a Redis (Upstash has a free plan) for exact limits.
- **The first request after a quiet spell** starts the function, which takes a few seconds.
- **Uploads** pass through Vercel, which refuses request bodies over about 4.5 MB even though the API accepts 15 MB.
- **Render instead:** `render.yaml` still describes the API as an always-on Render service (New › Blueprint; Render asks for a payment card even on its free plan). There, set `TRUST_PROXY=2` and the API's own timers do the background work.

## Still to do in phase 1

- A native mobile app (phase 4), if the Android app (a Trusted Web Activity, see Android app) is not enough: sign-in through the system browser, returning with a deep link, tokens in the phone's secure storage.
- Staging infrastructure.
- Have a lawyer read the privacy policy and terms (`apps/web/app/privacy`, `apps/web/app/terms`) before a wide launch, especially for students under 16 in the EU.
- An ESLint and Prettier setup.

The plan uses pnpm. This repo uses npm workspaces for now because pnpm isn't installed on this machine. Switching later only changes the lockfile and the `workspaces` field.

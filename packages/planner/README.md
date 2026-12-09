# @sc/planner

The scheduling engine behind My Planner. It is plain TypeScript with no database, clock or network access: the API passes in the student's courses, assessments, timetable, calendar items, current plan, today's date and the time now, and gets back the plan for the next 14 days.

```ts
import { plan } from '@sc/planner';

const { items, unplaced, atRisk } = plan({
  today: '2026-12-08',
  nowMinutes: 13 * 60,
  settings: { startTime: '16:00', endTime: '23:00', dailyMinutes: 180, sessionMinutes: 50, breakMinutes: 10, daysOff: [5], horizonDays: 14 },
  courses, topics, assessments, fixed, items: currentPlan, flashcardsDue: 18, openMistakes: 7,
});
```

- `items`: the whole plan from today, sorted. Planner sessions have `source: 'auto'` and a `why` line for the student.
- `unplaced`: unfinished sessions that did not fit anywhere in the next 14 days.
- `atRisk`: upcoming assessments with no study time before them, so the app can say so instead of overfilling days.

## Rules

Ported from the original app's `plan()` and extended. Each rule has a test in `test/engine.test.ts`.

- Classes, university calendar items and the student's own events are never overlapped, with a break kept around each. An all-day calendar item means no study that day.
- Sessions the student added, done sessions and locked sessions stay exactly where they are, and count toward the daily limit. Other future planner sessions are rebuilt on every run.
- An unfinished planner session from an earlier day, or from earlier today, moves to the next free slot and remembers the date it was first planned for.
- Exam day: a 30-minute final review ending 20 minutes before the start. Work due: a final check ending an hour before the deadline. Both may be before the usual start time (not before 06:00) and move earlier if a class is in the way.
- The day before an exam: a timed mock test, then a review of its mistakes, then topic revision.
- Other time goes to assessments in the next three weeks by priority: weight of the assessment type × course difficulty × share of topics not yet mastered ÷ days left. New topics come before studied ones, studied before mastered.
- With no deadline coming, time goes to the courses with the most unmastered topics.
- A short flashcard review (or the mistake notebook, when no cards are due) ends the day.
- Nothing exceeds the daily limit or runs past the end time. Days off get no sessions, except the review on the day of an assessment.
- The same input always gives the same plan.

All dates are `YYYY-MM-DD` and times `HH:MM` in the student's time zone. Day arithmetic uses UTC midnights, so daylight-saving changes never shift a day.

## Extras

- **Share of the grade:** `weightPercent` on an assessment scales its type's weight: 20% counts as 1, 10% as 0.75, 40% as 1.5 and 60% as 2 (`gradeFactor`). With no share given, the type's weight stands.
- **Free evenings:** `settings.freeEvenings` lists weekdays when nothing is planned after `eveningStart` (default 18:00). A review before an assessment that evening is still planned.
- **Travel time:** `travelMinutes` on a fixed event is kept free before its start and after its end, on top of the break.

## Where it is used

The API runs it in `apps/api/src/planner` (see "My Planner" in the root README): after every change, when a plan is opened on a new day, and in an hourly job.

## Run the tests

```powershell
npm test -w @sc/planner
```

The engine does not know which courses are official. The API merges a student's enrolled official courses (topics, exams, classes) with the ones they typed in before calling it; see `apps/api/src/planner/official.ts`. Flashcards due and open mistakes come from the Study Library.

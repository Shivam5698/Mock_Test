# Coding Mock Tests

A browser-based Java 17 coding mock-test app built with React and Vite. Tests, drafts, saved attempts, and results are stored locally in IndexedDB through Dexie; there is no backend or login.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Create a test in the builder or import one as JSON, then select **Start test** to review the instructions and begin an attempt. JSON imports accept a single test or an array of tests using schema version 1. `questions[].durationMinutes` may be `null` for whole-test timers; per-question timers require a positive integer.

The exam saves code, custom input, the current question, and timer deadlines locally. Reloading resumes the active attempt. A test timer applies to the whole test; a per-question timer starts when each question is first opened. Expiration of any timer finishes the full attempt. Finishing evaluates saved code against hidden cases and shows the score, case results, submitted code, and elapsed time. Completed attempts remain in the home-page history.

Opening a test's instructions initializes CheerpJ and compiles the Java runner in an isolated Web Worker before **Start attempt** is enabled. If loading fails, use **Retry** there. The builder supports questions, sample cases, and hidden cases; drafts are saved locally as you edit. Exported test JSON can be backed up or shared manually. The interface credits CheerpJ in its footer.

## Java runner

Empty source returns `CE`. Each run captures at most 20,000 output bytes; a call to `System.exit` is contained and reported as `RE` so it cannot terminate the runner. Runs are terminated after 10 seconds; a `TLE` requires reloading the page before running Java again. Reloading during a run restores the saved code and deadline; transient console status resets.

## Checks

```sh
npm run lint
npm test
npm run build
```

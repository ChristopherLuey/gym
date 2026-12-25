# GYM

A local-first, mobile workout and gym-machine planner. Built for quick sets, familiar equipment, and consistent training.

**Live app:** https://christopherluey.github.io/gym/

**Repository:** https://github.com/ChristopherLuey/gym

The complete requirements and acceptance contract are in [GOAL.md](GOAL.md). GitHub Pages deployment and the live application have been verified. See [STATUS.md](STATUS.md) for test evidence and verification limits.

## Run locally

Use Node.js 24 LTS and npm.

```sh
npm ci
npm run dev
```

Open the displayed URL with `/gym/`. For the offline-enabled production build:

```sh
npm test
npm run build
npx playwright install chromium webkit
npm run test:e2e
npm run preview
```

The service worker is built for production previews/deployments, not development mode. Playwright uses disposable browser profiles and synthetic data. Tests cover desktop Chromium, iPhone-sized Chromium, and iPhone-sized WebKit. WebKit emulation is not a physical iPhone test.

For a real production-update check, run `node scripts/verify-production-update.mjs` before publishing a changed application build. It saves a synthetic active workout in an isolated browser, then waits. After deployment succeeds, press Enter. The check verifies deferred update activation, retained history/settings, the changed JavaScript bundle, and persistent offline logging. Its report and screenshot are written under ignored `test-results/`.

## Using GYM

- Choose units and days, optionally enter weight, then preview the plan. Skipping equipment keeps the standard machines. Restore a backup on the first screen or later under **More → Settings**.
- **Today** shows the planned exercises and machines in order. Tap a machine for a closer look, start the workout, make up a missed day or resume at the current set.
- **Workout** shows one exercise, its equipment, weight, reps and **Set complete**. Enter the first load or use the previous value for that exercise and machine. An empty load needs an entry. Zero is allowed. Tap the plus and minus buttons or type directly.
- The next set opens when the rest timer expires. Skip rest, add 30 seconds or undo the last set. A pause freezes the remaining rest until you resume. With full rests, Full Body A takes 24 set confirmations and one save from the first ready set, excluding number entry.
- **Busy?** lets you do the next exercise first or switch equipment for the remaining sets. Completed sets keep their original machine and history. A swap leaves the saved program intact and repeating the workout keeps the original number of exercises.
- Use **Workout plan** to jump to a pending exercise, edit the session, finish early or discard it. On desktop the plan also appears beside the set. The editor holds warm-ups, corrections, RIR, rest intervals, fatigue and notes. The final set goes straight to **Save workout**.
- **Plan** holds your weekly schedule, exercise order, prescriptions, equipment assignments and custom programs. Starting early or making up a session counts toward the selected date. History retains the actual date. Extra and repeated sessions leave the schedule alone.
- **Machines** puts planned equipment first, with illustrations, search, favorites, optional local photos, grouping and usage history. Existing setup notes remain available for reference.
- **Progress** compares loads for the same exercise, machine and rep count. Switch to bodyweight or open weekly totals, records, machine use and history. First loads establish a baseline.
- **More → Nutrition** shares daily weigh-ins with Progress. Log protein, use favorite meals and undo entries with or without detailed tracking. Calorie tracking is optional.
- **More → Settings** includes profile, units, theme, storage and backup controls. The installed app works offline after the first online load.

## Current training plan

Every exercise defaults to **4 sets × 10 reps**, including repeat-last-workout and newly added exercises. The former introductory set cap is removed. Rest defaults to 120 seconds for bench press, rows, pulldowns, and leg press; 90 seconds for accessories.

| Day           | Exercise order                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Monday · A    | Bench press → Lat pulldown → Leg press → Dumbbell lateral raise → Dumbbell biceps curl → Ab crunch                            |
| Wednesday · B | Chest-supported row → Leg press → Chest fly → Seated leg curl → Tricep pushdowns → Ab crunch                                  |
| Friday · C    | Bench press → Lat pulldown → Seated leg curl → Reverse fly → Dumbbell lateral raise → Dumbbell biceps curl → Tricep pushdowns |

Bench press uses a barbell and bench; “deltoid lift” means a dumbbell lateral raise. Reverse fly targets rear delts and upper back. Cable work is assigned only to triceps. Priority compound exercises precede accessories; abs finish their sessions. This ordering follows conventional fatigue management, with no claim that one sequence guarantees more muscle growth ([HPRC exercise-order guidance](https://www.hprc-online.org/physical-fitness/training-performance/choosing-right-exercises-optimize-your-resistance-training)).

Schema 3 applies the revised plan once to existing installations and older imports. It retains program names/days, custom equipment details, completed history, and in-progress sessions. A database upgrade saves a recovery snapshot. Retired cable curls/raises remain as archived records so their historical loads are never mistaken for dumbbell performance. A session already in progress keeps its original prescription; the revised program applies to the next session.

## Storage upgrade

IndexedDB version 4 separates the active session, completed workouts and equipment photos from profile and program data. A draft write touches the active session only. Set completion commits the checked set, any carried loads, the next position and the rest deadline together. Concurrent edits are checked against the session revision. Saving a workout adds its history record and clears the live session in one transaction.

The upgrade retains a recovery copy and verifies the migrated records before committing. Backup format 4 accepts imports from versions 1 through 4. Export and import both have a 100 MB limit. A backup can include a session in progress.

## Privacy and backups

Personal data is stored in IndexedDB on the current device/browser. There is no account, telemetry, remote data API, or configured cloud sync. GitHub Pages serves application files only. The external protein-guidance link is opened only when selected.

**iPhone, laptop, Safari, and home-screen storage can be separate.** They do not automatically synchronize. Export a JSON backup in Settings and import it on the other device to transfer data. Import replaces the destination data. Independent edits cannot be merged. It saves a pre-import recovery snapshot first and is disabled during an active workout.

Keep backups outside the browser. Clearing browser data, private browsing, device loss, and storage eviction can remove local records. Persistent storage is requested when supported, but it is not a substitute for backups. Exported files contain private health/training information and any equipment photos; do not commit them.

## iPhone installation

1. Open the deployed URL in Safari.
2. Tap **Share → Add to Home Screen → Add**.
3. Open GYM from its icon online once to cache the app.
4. Set up your profile in the context you intend to use. Transfer existing data with export/import if necessary.

Timers use absolute timestamps and recover after backgrounding. iOS can suspend background execution; the app does not promise background alarms. Updates prompt the user and cannot be activated through the UI while a workout is active.

## Data and calculation definitions

- Loads are stored in kilograms and converted for display. Body measurements use centimeters.
- Working volume = sum of load × repetitions for checked working sets with at least one repetition. Warm-ups and unfinished sets are excluded.
- Machine usage frequency counts completed workouts containing at least one completed working set for that equipment. Multiple exercises on one machine count as one session.
- A load record is the heaviest completed working set on the same exercise and machine. First logged bests are labeled as baselines, not improvement over nonexistent history.
- Revisiting the same exercise and machine in one session produces one load record. Improvement summaries compare against earlier completed sessions and exclude first baselines.
- Weekly frequency charts retain inactive weeks. Weight trends compare the current seven calendar days (including today) with the preceding seven; they exclude future entries and require measurements in both periods. Target direction compares each average's distance from the target. Sparse or uneven weigh-ins can limit interpretation.
- Different machines are not interchangeable resistance measurements. Historical names and setup values are snapshots; IDs retain association after renaming or archiving.
- Muscle coverage counts direct sets. Secondary muscles are documented but excluded from coverage totals to avoid double-counting.
- Double progression requires all prescribed working sets to reach the upper rep bound at one load, without high fatigue or recorded zero RIR. It suggests the machine's configured increment; the user must accept or manually override it.
- Protein defaults to 1.6 g/kg of the latest weight, editable by the user. This falls within the ISSN 1.4–2.0 g/kg/day guidance for most exercising adults: [ISSN position stand](https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/).
- Calories are optional and entered by the user. Height is not used to invent a calorie prescription.
- The progress overview summarizes recorded sessions, machines, and improved load records. It does not measure muscle mass or predict exact gains.

## Architecture

React + TypeScript + Vite, accessible native form controls and dialogs, Lucide icons, Recharts, Dexie IndexedDB, Zod validation, and vite-plugin-pwa. Styling is a small purpose-built CSS system instead of a template or large component framework. System typography avoids remote font dependencies. Charts are in a separate bundle and precached for offline use.

- `src/model.ts`: typed, validated domain schema and unit/date utilities.
- `src/seed.ts`: exercise/equipment library and initial programs; no personal history.
- `src/logic.ts`: pure progression, records, timing, planning, and calculations.
- `src/guide.ts` and `src/GuidedWorkout.tsx`: persistent set/rest transitions. Rest ends automatically. Each set needs an explicit confirmation. Older backups containing a setup stage open directly on their saved set, without changing logged data.
- `src/MachineVisual.tsx`: offline equipment illustrations and user-photo display, shared across the core screens.
- `src/db.ts`: versioned storage, migration, transactional updates, cross-tab notification, backup validation, and recovery.
- Individual screen modules own their UI; `src/ui.tsx` provides accessible primitives.
- Stable IDs and schema/revision metadata leave room for future authenticated sync. A future backend must add per-user access policies, explicit conflict handling, and secure authentication; no sync behavior is simulated now.

## GitHub Pages deployment

The application is configured specifically for `/gym/`, including manifest scope, start URL, icons, hashed assets, and service-worker fallback. Hash-based navigation avoids static-host deep-link failures.

`ChristopherLuey/gym` is configured with **Settings → Pages → Source: GitHub Actions** and HTTPS enforced. `.github/workflows/deploy.yml` runs unit tests, type checks/build, and browser tests before uploading and deploying. Pull requests run checks without deployment. Every push to `main` triggers the same gate and deployment.

After a successful workflow, verify the live URL, `/gym/manifest.webmanifest`, icons, offline reload, navigation, and a saved workout. Never put personal access tokens or backend secrets in this client application.

If a connected GitHub integration cannot create repositories or manage Pages, authenticate the official GitHub CLI on the deployment machine with `gh auth login --hostname github.com --git-protocol https --web --skip-ssh-key --scopes workflow`. Complete the one-time device authorization in your usual browser as ChristopherLuey. This is separate from connector authentication. Keep credentials in the operating system credential store, outside this repository. After authentication, repository creation and Pages configuration can be completed through `gh`; source pushes and the checked-in workflow handle subsequent deployments.

## Development conventions

Use `npm run check` for typing and `npm test` for domain/storage tests. `npx prettier --write src e2e` formats source. Icons are original vector artwork in `public/icon.svg`; regenerate PNG sizes with `node scripts/icons.mjs`. No third-party exercise imagery is bundled.

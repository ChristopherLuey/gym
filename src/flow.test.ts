import { it, expect, describe, vi, afterEach } from "vitest";
import Dexie from "dexie";
import { GymDB, readState, encodeBackup, decodeBackup, restore } from "./db";
import { seed } from "./seed";
import {
  completeGuidedSet,
  guidePosition,
  undoGuidedSet,
  pauseOrResume,
  parseDraft,
  initialDraft,
  doLater,
} from "./guide";
import {
  startWorkout,
  repeatProgram,
  plannedCompletion,
  nextProgram,
  recordTimeline,
  previous,
  machineStats,
} from "./logic";
import { swapRemaining, compatible } from "./equipment";
const setup = () => {
  const s = seed(),
    w = startWorkout(s, s.programs[0]);
  const e = w.entries[0];
  const draft = { weight: "125.5", reps: "10", units: "lb" as const };
  return { s, w, e, draft };
};
afterEach(() => vi.useRealTimers());
describe("one-tap sessions", () => {
  it("rejects blanks and incomplete numbers, preserves deliberate zero, decimals and local separators", () => {
    const { draft } = setup();
    for (const weight of ["", "-4", "1e3", "125.", "2001", ".."])
      expect(parseDraft({ ...draft, weight })).toBeNull();
    for (const reps of ["0", "", "1.5", "201"])
      expect(parseDraft({ ...draft, reps })).toBeNull();
    expect(parseDraft({ ...draft, weight: "0" })?.kg).toBe(0);
    expect(parseDraft({ ...draft, weight: "125,5" })).toEqual(
      parseDraft(draft),
    );
  });
  it("keeps quarter-unit loads on subsequent sets and after undo", () => {
    for (const units of ["lb", "kg"] as const) {
      const { w, e } = setup();
      const draft = { units, weight: "51.25", reps: "10" };
      completeGuidedSet(w, e.id, e.sets[0].id, 1000, draft);
      expect(initialDraft(e.sets[1], units)).toEqual(draft);
      undoGuidedSet(w);
      expect(initialDraft(e.sets[0], units)).toEqual(draft);
    }
  });
  it("commits the typed value once, preserves explicit edits and undoes default carries", () => {
    const { w, e, draft } = setup();
    e.sets[2].edited = true;
    e.sets[2].kg = 42;
    completeGuidedSet(w, e.id, e.sets[0].id, 1000, draft);
    completeGuidedSet(w, e.id, e.sets[0].id, 1000, draft);
    expect(e.sets.filter((x) => x.done)).toHaveLength(1);
    expect(e.sets[1].kg).toBeCloseTo(56.93, 1);
    expect(e.sets[2].kg).toBe(42);
    undoGuidedSet(w);
    expect(e.sets[1].kg).toBe(0);
    expect(e.sets[1].unloaded).toBe(true);
    expect(e.sets[2].kg).toBe(42);
  });
  it("resumes remaining rest after a pause, with zero rest and last set going straight through", () => {
    const { w, e, draft } = setup();
    w.entries = [e];
    e.sets = e.sets.slice(0, 3);
    e.rest = 10;
    completeGuidedSet(w, e.id, e.sets[0].id, 1000, draft);
    pauseOrResume(w, 4000);
    pauseOrResume(w, 50000);
    expect(w.restUntil).toBe(57000);
    e.rest = 0;
    completeGuidedSet(w, e.id, e.sets[1].id, 57000, draft);
    expect(w.restUntil).toBeNull();
    e.rest = 90;
    completeGuidedSet(w, e.id, e.sets[2].id, 60000, draft);
    expect(w.restUntil).toBeNull();
    expect(guidePosition(w).entry).toBeUndefined();
    undoGuidedSet(w);
    expect(guidePosition(w).set?.id).toBe(e.sets[2].id);
  });
  it("defers an occupied station only for today", () => {
    const { w, s, e } = setup();
    doLater(w, e.id);
    expect(guidePosition(w).entry?.exerciseId).toBe("pulldown");
    expect(w.entries.at(-1)).toBe(e);
    expect(s.programs[0].items[0].exerciseId).toBe("bench");
  });
  it("keeps a split exercise in one repeat slot and remembers separate machine loads", () => {
    const { w, s, e, draft } = setup();
    completeGuidedSet(w, e.id, e.sets[0].id, 1000, draft);
    swapRemaining(s, w, e.id, "bench", "m-press");
    const other = w.entries[1];
    expect(other.sets).toHaveLength(3);
    expect(other.sets[0].unloaded).toBe(true);
    completeGuidedSet(w, other.id, other.sets[0].id, 2000, {
      ...draft,
      weight: "80",
    });
    w.finished = Date.now();
    s.history.push(w);
    expect(machineStats(s, "m-press").sets).toBe(1);
    expect(machineStats(s, "m-bench").sets).toBe(1);
    expect(previous(s, "bench", "m-press")?.sets[0].kg).not.toBe(e.sets[0].kg);
    expect(repeatProgram(w).items).toHaveLength(6);
    expect(
      compatible(
        s.machines.find((m) => m.id === "m-cable")!,
        "bench",
      ),
    ).toBe(false);
  });
  it("recognizes a v3 partial substitution without merging independent full exercises", () => {
    const { w, e } = setup();
    const part = {
      ...structuredClone(e),
      id: "old-replacement",
      machineId: "m-press",
      sets: e.sets.slice(1),
      targetSets: 3,
    };
    delete part.slotId;
    delete e.slotId;
    e.sets = e.sets.slice(0, 1);
    e.sets[0].done = true;
    w.entries.splice(1, 0, part);
    expect(repeatProgram(w).items).toHaveLength(6);
    w.entries.push({
      ...e,
      id: "intentional",
      targetSets: 4,
      sets: [...e.sets, ...part.sets],
    });
    expect(repeatProgram(w).items).toHaveLength(7);
  });
  it("separates calendar dates from actual time and intentional extras", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-20T12:00:00"));
    const s = seed();
    const w = startWorkout(s, s.programs[1], "2026-10-21");
    w.finished = Date.now();
    s.history.push(w);
    expect(plannedCompletion(s)).toEqual({ matched: 1, planned: 3, extra: 0 });
    vi.setSystemTime(new Date("2026-10-21T12:00:00"));
    expect(nextProgram(s)?.program.name).toBe("Full Body C");
    s.history.push({ ...w, id: "extra", plannedDate: null });
    expect(plannedCompletion(s)).toEqual({ matched: 1, planned: 3, extra: 1 });
  });
  it("counts only increases after a baseline", () => {
    const { s, w, e } = setup();
    e.sets[0].done = true;
    e.sets[0].kg = 20;
    w.finished = Date.now();
    s.history.push(w, {
      ...structuredClone(w),
      id: "next",
      finished: w.finished + 100,
    });
    s.history[1].entries[0].sets[0].kg = 25;
    expect(recordTimeline(s).map((x) => [x.kg, x.first])).toEqual([
      [25, false],
      [20, true],
    ]);
  });
  it("upgrades v3 in place with a recovery copy, preserving active work, history and photos across restore", async () => {
    const { s, w, e, draft } = setup();
    s.profile.onboarded = true;
    s.active = w;
    e.sets[0].draft = draft;
    s.machines[0].photo = "data:image/png;base64,AA==";
    s.history.push({
      ...structuredClone(w),
      id: "prior",
      finished: Date.now(),
    });
    const old = new Dexie(crypto.randomUUID());
    old.version(3).stores({ state: "id", recovery: "id,created" });
    await old.table("state").put({ id: "main", value: s, revision: 23 });
    old.close();
    const db = new GymDB(old.name);
    try {
      expect(await readState(db)).toEqual(s);
      expect((await db.state.get("main"))?.value.history).toEqual([]);
      expect((await db.recovery.toArray())[0].value).toEqual(s);
      expect((await db.live.get("main"))?.revision).toBe(23);
      await db.live.put({ id: "main", revision: 24, value: null });
      await restore(db, decodeBackup(encodeBackup(s)));
      expect(await readState(db)).toEqual(s);
    } finally {
      await db.delete();
    }
  });
});

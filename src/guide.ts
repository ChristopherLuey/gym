import {
  type Workout,
  type WorkoutSet,
  type Profile,
  type Entry,
  loadFromKg,
  toKg,
} from "./model";

export function guidePosition(w: Workout) {
  const entry =
    w.entries.find((e) => e.id === w.guide?.entryId && pending(e)) ??
    w.entries.find(pending);
  const set = entry?.sets.find((s) => !s.done);
  return { entry, set, stage: "train" as const };
}
export const pending = (e: Entry) => e.sets.some((s) => !s.done);
export function continueGuide(w: Workout) {
  w.restUntil = null;
  const { entry } = guidePosition(w);
  w.guide = entry ? { entryId: entry.id, stage: "train" } : undefined;
}
export function pauseOrResume(w: Workout, now = Date.now()) {
  if (w.pausedAt !== null) {
    w.pausedMs += Math.max(0, now - w.pausedAt);
    w.pausedAt = null;
    w.restUntil = w.pausedRest ? now + w.pausedRest : null;
    delete w.pausedRest;
  } else {
    w.pausedAt = now;
    w.pausedRest = Math.max(0, (w.restUntil ?? 0) - now);
    w.restUntil = null;
  }
}
export function doLater(w: Workout, entryId: string) {
  const e = w.entries.find((x) => x.id === entryId);
  const next = w.entries.find((x) => x.id !== entryId && pending(x));
  if (!e || !next || !pending(e)) return;
  w.entries = w.entries.filter((x) => x !== e).concat(e);
  w.guide = { entryId: next.id, stage: "train" };
  w.restUntil = null;
}
export type Draft = NonNullable<WorkoutSet["draft"]>;
export function initialDraft(s: WorkoutSet, units: Profile["units"]): Draft {
  if (s.draft?.units === units) return s.draft;
  return {
    units,
    weight: s.unloaded && s.kg === 0 ? "" : String(loadFromKg(s.kg, units)),
    reps: String(s.reps),
  };
}
export function parseDraft(d: Draft) {
  const weight = Number(d.weight.replace(",", "."));
  if (
    !/^\d{1,4}([.,]\d{1,2})?$/.test(d.weight) ||
    weight > 2000 ||
    !/^\d{1,3}$/.test(d.reps) ||
    +d.reps < 1 ||
    +d.reps > 200
  )
    return null;
  return { kg: toKg(weight, d.units), reps: Number(d.reps) };
}
export function completeGuidedSet(
  w: Workout,
  entryId: string,
  setId: string,
  now: number,
  draft?: Draft,
) {
  if (w.pausedAt !== null || (w.restUntil ?? 0) > now) return;
  const { entry, set } = guidePosition(w);
  if (!entry || entry.id !== entryId || !set || set.id !== setId || set.done)
    return;
  const oldKg = set.kg;
  if (draft) {
    const parsed = parseDraft(draft);
    if (!parsed) return;
    if (String(loadFromKg(set.kg, draft.units)) !== draft.weight || set.unloaded)
      set.kg = parsed.kg;
    set.reps = parsed.reps;
  }
  if (set.reps < 1) return;
  delete set.draft;
  set.done = true;
  set.unloaded = false;
  const changed: NonNullable<Workout["undo"]>["changed"] = [];
  for (const upcoming of entry.sets) {
    if (
      upcoming.done ||
      upcoming.kind !== set.kind ||
      upcoming.edited ||
      upcoming.draft
    )
      continue;
    if (!upcoming.unloaded && upcoming.kg !== oldKg) continue;
    changed.push({
      id: upcoming.id,
      kg: upcoming.kg,
      unloaded: upcoming.unloaded,
    });
    upcoming.kg = set.kg;
    upcoming.unloaded = false;
  }
  w.undo = { entryId, setId, changed };
  w.guide = { entryId, stage: "train", lastSetId: setId };
  const next = guidePosition(w).entry;
  w.restUntil = next && entry.rest ? now + entry.rest * 1000 : null;
  if (next) w.guide.entryId = next.id;
}
export function undoGuidedSet(w: Workout) {
  const entry = w.entries.find(
    (e) => e.id === (w.undo?.entryId ?? w.guide?.entryId),
  );
  const set = entry?.sets.find(
    (s) => s.id === (w.undo?.setId ?? w.guide?.lastSetId),
  );
  if (!entry || !set || w.pausedAt !== null) return;
  for (const old of w.undo?.changed ?? []) {
    const s = entry.sets.find((x) => x.id === old.id);
    if (s && !s.done && !s.edited && !s.draft) Object.assign(s, old);
  }
  set.done = false;
  w.restUntil = null;
  w.guide = { entryId: entry.id, stage: "train" };
  delete w.undo;
}

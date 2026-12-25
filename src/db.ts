import Dexie, { type Table } from "dexie";
import {
  stateSchema,
  workoutSchema,
  type State,
  type Workout,
  type Machine,
} from "./model";
import { seed } from "./seed";
import { updateTrainingPlan } from "./training-update";
export class GymDB extends Dexie {
  state!: Table<{ id: string; value: State; revision: number }, string>;
  recovery!: Table<{ id: string; value: State; created: number }, string>;
  sessions!: Table<Workout, string>;
  equipment!: Table<Machine, string>;
  live!: Table<{ id: string; revision: number; value: Workout | null }, string>;
  constructor(name = "gym-local") {
    super(name);
    this.version(1).stores({ state: "id", recovery: "id,created" });
    this.version(2)
      .stores({ state: "id", recovery: "id,created" })
      .upgrade((tx) =>
        tx
          .table("state")
          .toCollection()
          .modify((row) => {
            if (row.value.schema === 1) {
              row.value.schema = 2;
              row.value.measurements ??= [];
              row.value.meals ??= [];
            }
            row.revision = row.revision ?? 0;
          }),
      );
    this.version(3)
      .stores({ state: "id", recovery: "id,created" })
      .upgrade(async (tx) => {
        const rows = await tx.table("state").toArray();
        for (const row of rows) {
          // Preserve the complete pre-update data before revising future plans.
          await tx.table("recovery").put({
            id: crypto.randomUUID(),
            value: row.value,
            created: Date.now(),
          });
          await tx.table("state").put({
            ...row,
            snapshotTaken: true,
            value: migrate(row.value),
            revision: row.revision ?? 0,
          });
        }
      });
    this.version(4)
      .stores({ live: "id", sessions: "id,finished", equipment: "id" })
      .upgrade(async (tx) => {
        const row = await tx.table("state").get("main");
        if (!row) return;
        const s = migrate(row.value);
        // Older versions already received a snapshot in the v3 upgrade.
        if (!row.snapshotTaken) {
          await tx
            .table("recovery")
            .put({ id: crypto.randomUUID(), created: Date.now(), value: s });
        }
        await split(this, s, row.revision ?? 0);
        const copy = await readState(this);
        if (
          !copy ||
          copy.history.length !== s.history.length ||
          JSON.stringify(copy.machines) !== JSON.stringify(s.machines) ||
          JSON.stringify(copy.active) !== JSON.stringify(s.active) ||
          copy.history.some(
            (w, i) => JSON.stringify(w) !== JSON.stringify(s.history[i]),
          )
        )
          throw new Error("Could not verify workout migration.");
      });
  }
}
// The settings row retains ID order so backups and chronological ties round-trip.
type Core = {
  id: string;
  value: State;
  revision: number;
  sessionIds?: string[];
  machineIds?: string[];
};
function core(s: State, revision: number): Core {
  return {
    id: "main",
    revision,
    sessionIds: s.history.map((w) => w.id),
    machineIds: s.machines.map((m) => m.id),
    value: { ...s, active: null, history: [], machines: [] },
  };
}
async function split(db: GymDB, s: State, revision: number) {
  await db.sessions.clear();
  await db.equipment.clear();
  await db.sessions.bulkPut(s.history);
  await db.equipment.bulkPut(s.machines);
  await db.live.put({ id: "main", value: s.active, revision });
  await db.state.put(core(s, revision));
}
export async function readState(
  db: GymDB,
  row?: Core,
): Promise<State | undefined> {
  row ??= await db.state.get("main");
  if (!row) return;
  if (!row.sessionIds || !row.machineIds) return migrate(row.value);
  const live = await db.live.get("main");
  if (!live) throw Error("Missing session storage");
  return validateState({
    ...row.value,
    history: await db.sessions.bulkGet(row.sessionIds),
    machines: await db.equipment.bulkGet(row.machineIds),
    active: live.value,
  });
}
export function migrate(input: unknown): State {
  const v = structuredClone(input) as Record<string, unknown>;
  if (v?.schema === 1) {
    v.schema = 2;
    v.measurements ??= [];
    v.meals ??= [];
  }
  if (v?.schema === 2) {
    return validateState(
      updateTrainingPlan(validateState({ ...v, schema: 3 })),
    );
  }
  return validateState(v);
}
export function validateState(input: unknown): State {
  const s = stateSchema.parse(input);
  for (const items of [
    s.exercises,
    s.machines,
    s.programs,
    s.history,
    s.weights,
    s.nutrition,
    s.meals,
    s.measurements,
  ])
    if (new Set(items.map((i) => i.id)).size !== items.length)
      throw new Error("Duplicate record IDs in backup.");
  const ex = new Set(s.exercises.map((e) => e.id)),
    machines = new Set(s.machines.map((m) => m.id));
  const unique = (ids: string[]) => new Set(ids).size === ids.length;
  for (const p of s.programs) {
    if (
      !unique(p.items.map((i) => i.id)) ||
      new Set(p.days).size !== p.days.length
    )
      throw new Error("Duplicate program items or training days.");
  }
  for (const p of s.programs)
    for (const i of p.items)
      if (!ex.has(i.exerciseId) || (i.machineId && !machines.has(i.machineId)))
        throw new Error("A program references missing equipment or exercises.");
  for (const w of [...s.history, ...(s.active ? [s.active] : [])]) {
    if (w.plannedDate) {
      const date = new Date(w.plannedDate + "T12:00:00Z");
      if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== w.plannedDate
      )
        throw Error("Invalid scheduled day.");
    }
    if (
      !unique(w.entries.map((e) => e.id)) ||
      w.started < 0 ||
      (w.finished !== null && w.finished < w.started) ||
      (w.pausedAt !== null && w.pausedAt < w.started)
    )
      throw new Error("Invalid workout timeline or duplicate exercises.");
    for (const e of w.entries)
      if (!ex.has(e.exerciseId) || (e.machineId && !machines.has(e.machineId)))
        throw new Error("A workout references missing equipment or exercises.");
      else if (!unique(e.sets.map((set) => set.id)) || e.max < e.min)
        throw new Error("Invalid exercise prescription or duplicate sets.");
  }
  if (s.active && s.history.some((w) => w.id === s.active!.id))
    throw new Error("The active session is duplicated in history.");
  for (const entry of [...s.weights, ...s.nutrition, ...s.measurements]) {
    const parsed = new Date(`${entry.date}T12:00:00Z`);
    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== entry.date
    )
      throw new Error("Invalid calendar date.");
  }
  if (s.history.some((w) => w.finished === null))
    throw new Error("Completed history contains unfinished workouts.");
  if (s.active?.finished !== null && s.active)
    throw new Error("Active workout is already finished.");
  return s;
}
export const backupLimit = 100_000_000;
export const backupVersion = 4;
function checkSize(raw: string) {
  if (new Blob([raw]).size > backupLimit)
    throw new Error("Backup exceeds the 100 MB limit.");
}
export function encodeBackup(s: State) {
  const raw = JSON.stringify({
    app: "GYM",
    version: backupVersion,
    exportedAt: new Date().toISOString(),
    data: validateState(s),
  });
  checkSize(raw);
  return raw;
}
export function decodeBackup(raw: string) {
  checkSize(raw);
  const v = JSON.parse(raw);
  if (v?.app !== "GYM" || ![1, 2, 3, backupVersion].includes(v.version))
    throw new Error("This is not a supported GYM backup.");
  return migrate(v.data);
}
export async function restore(db: GymDB, s: State) {
  s = migrate(s);
  await db.transaction("rw", db.tables, async () => {
    const row = await db.state.get("main");
    const before = await readState(db, row);
    if (before?.active)
      throw new Error(
        "Finish or discard the active workout before restoring a backup.",
      );
    if (before)
      await db.recovery.put({
        id: crypto.randomUUID(),
        value: before,
        created: Date.now(),
      });
    const live = await db.live.get("main");
    await split(db, s, Math.max(row?.revision ?? 0, live?.revision ?? 0) + 1);
  });
}
export const db = new GymDB();
let current: State = seed();
let loaded = false;
let error = "";
let pendingSaves = 0;
const listeners = new Set<() => void>();
let snapshot = { state: current, loaded, error, saving: false };
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("gym-changes")
    : null;
function emit() {
  snapshot = { state: current, loaded, error, saving: pendingSaves > 0 };
  listeners.forEach((f) => f());
}
export const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const getSnapshot = () => snapshot;
let revision = 0,
  liveRevision = 0;
let conflictEpoch = 0;
async function refresh() {
  const data = await db.transaction("rw", db.tables, async () => {
    const row = await db.state.get("main");
    if (!row) {
      const s = seed();
      await split(db, s, 0);
      return { s, rev: 0, live: 0 };
    }
    const s = await readState(db, row);
    if (!s) throw Error("Missing profile.");
    return {
      s,
      rev: row.revision,
      live: (await db.live.get("main"))!.revision,
    };
  });
  current = data.s;
  revision = data.rev;
  liveRevision = data.live;
  loaded = true;
}
let queue = Promise.resolve();
class ChangedElsewhere extends Error {}
function check(match: boolean) {
  if (!match)
    throw new ChangedElsewhere(
      "Workout changed in another tab. Check it and retry.",
    );
}
function enqueue(fn: () => Promise<void>, notify = true, read = false) {
  const epoch = conflictEpoch;
  pendingSaves++;
  const task = queue.then(async () => {
    try {
      if (!read && epoch !== conflictEpoch)
        throw Error("Pending changes cancelled. Check the latest session.");
      await fn();
      error = "";
      if (notify) channel?.postMessage("changed");
    } catch (e) {
      if (e instanceof ChangedElsewhere) {
        conflictEpoch++;
        await refresh();
      }
      error =
        (loaded ? "Change not saved. " : "Storage unavailable. ") +
        (e instanceof Error ? e.message : String(e));
      loaded = true;
      throw e;
    } finally {
      pendingSaves--;
      emit();
    }
  });
  queue = task.catch(() => {});
  return task;
}
export function load() {
  return enqueue(refresh, false, true).catch(() => {});
}
export function change(fn: (s: State) => void) {
  return enqueue(async () => {
    const next = await db.transaction("rw", db.tables, async () => {
      const row = await db.state.get("main"),
        live = await db.live.get("main");
      check(row?.revision === revision && live?.revision === liveRevision);
      // General changes never edit completed history. Finish is the only append.
      const next: State = {
        ...structuredClone({ ...current, history: [] }),
        history: [...current.history],
      };
      fn(next);
      validateState({
        ...next,
        history: next.history.slice(current.history.length),
      });
      if (next.history.length > current.history.length) {
        await db.sessions.bulkAdd(next.history.slice(current.history.length));
      } else next.history = current.history;
      const changed = next.machines.filter(
        (m, i) => JSON.stringify(m) !== JSON.stringify(current.machines[i]),
      );
      if (changed.length) await db.equipment.bulkPut(changed);
      await db.state.put(core(next, revision + 1));
      await db.live.put({
        id: "main",
        value: next.active,
        revision: liveRevision + 1,
      });
      return next;
    });
    current = next;
    revision++;
    liveRevision++;
  });
}
// The hot path touches one small row. Commit before publishing to React.
export function changeActive(
  id: string,
  fn: (w: Workout) => void,
  notify = true,
) {
  return enqueue(async () => {
    const next = await db.transaction("rw", db.live, async () => {
      const live = await db.live.get("main");
      if (
        !live?.value ||
        live.value.id !== id ||
        live.revision !== liveRevision
      )
        throw new ChangedElsewhere(
          "This session changed. Check it before retrying.",
        );
      fn(live.value);
      const value = workoutSchema.parse(live.value);
      await db.live.put({ id: "main", value, revision: liveRevision + 1 });
      return value;
    });
    current = { ...current, active: next };
    liveRevision++;
  }, notify);
}
export function importState(s: State) {
  return enqueue(async () => {
    await restore(db, s);
    await refresh();
  });
}
if (channel) channel.onmessage = () => void load();

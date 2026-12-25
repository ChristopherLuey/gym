import { useEffect, useState } from "react";
import {
  Check,
  Plus,
  Timer,
  ArrowUp,
  ArrowDown,
  Trash2,
  RefreshCw,
  BookOpen,
  Flag,
  Trophy,
} from "lucide-react";
import {
  type State,
  type Workout as WorkoutType,
  type Entry,
  type WorkoutSet,
  uid,
  loadFromKg,
  toKg,
  formatDate,
  repTarget,
} from "./model";
import { change, changeActive } from "./db";
import {
  duration,
  newEntry,
  previous,
  progression,
  working,
  setCount,
  volume,
  records,
} from "./logic";
import { Button, Card, Field, Heading, Modal, Stat, Empty } from "./ui";
import { ExerciseDetail } from "./Programs";
import { GuidedWorkout } from "./GuidedWorkout";
import { Swap } from "./Swap";
import { initialDraft, parseDraft, pauseOrResume, pending } from "./guide";
import { defaultMachine } from "./equipment";
import { nextProgram } from "./logic";
import { WorkoutHeader } from "./WorkoutHeader";
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export function WorkoutSummary({
  state: s,
  workout: w,
  onClose,
}: {
  state: State;
  workout: WorkoutType;
  onClose: () => void;
}) {
  const prs = records(s, w).filter((r) => !r.first);
  const next = nextProgram(s);
  return (
    <Modal title="Workout saved" onClose={onClose}>
      <div className="summary-hero">
        <div className="summary-icon">
          <Check size={32} />
        </div>
        <span className="eyebrow">
          SESSION COMPLETE · {formatDate(w.finished!)}
        </span>
        <h2>{w.name}</h2>
      </div>
      <div className="stats-grid compact">
        <Stat label="Time" value={clock(duration(w))} />
        <Stat label="Working sets" value={setCount(w)} />
        <Stat
          label={`Volume · ${s.profile.units}`}
          value={Math.round(
            loadFromKg(volume(w), s.profile.units),
          ).toLocaleString()}
        />
      </div>
      {prs.map((r, i) => (
        <div className="record" key={i}>
          <Trophy size={20} />
          <div>
            <strong>
              {r.first ? "First recorded best" : "New load record"} · {r.name}
            </strong>
            <small>
              {r.machine} · {loadFromKg(r.kg, s.profile.units)}{" "}
              {s.profile.units}
            </small>
          </div>
        </div>
      ))}
      {next && (
        <div className="list-line">
          <strong>Next · {next.program.name}</strong>
          <span>{formatDate(next.date.getTime())}</span>
        </div>
      )}
      <details>
        <summary>Your session</summary>
        {w.entries.map((e) => (
          <div className="summary-entry" key={e.id}>
            <strong>{e.exerciseName}</strong>
            <small>{e.machineName}</small>
            <p>
              {e.sets
                .filter((s) => s.done)
                .map(
                  (set) =>
                    `${loadFromKg(set.kg, s.profile.units)} × ${set.reps}${set.kind === "warmup" ? " (warm-up)" : ""}`,
                )
                .join(" / ") || "No sets completed"}
            </p>
          </div>
        ))}
        {w.notes && <p className="note">{w.notes}</p>}
      </details>
      <Button variant="primary full" onClick={onClose}>
        Done
      </Button>
    </Modal>
  );
}
export function Workout({
  state: s,
  navigate,
  showWorkout,
}: {
  state: State;
  navigate: (p: string) => void;
  showWorkout: (id: string) => void;
}) {
  const w = s.active;
  const [now, setNow] = useState(Date.now()),
    [editing, setEditing] = useState(false),
    [replacement, setReplacement] = useState<string | null>(null),
    [exercise, setExercise] = useState<string | null>(null),
    [add, setAdd] = useState(false),
    [addId, setAddId] = useState(s.exercises[0].id),
    [confirm, setConfirm] = useState<"finish" | "discard" | null>(null),
    [notice, setNotice] = useState("");
  useEffect(() => {
    const deadline = w?.restUntil;
    if (!deadline || w?.pausedAt !== null) return;
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= deadline) clearInterval(id);
    };
    const id = setInterval(tick, 500);
    tick();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, [w?.restUntil, w?.pausedAt]);
  const mutate = (fn: (w: WorkoutType) => void) => {
    if (w) void changeActive(w.id, fn).catch(() => {});
  };
  const edit = (id: string, fn: (e: Entry) => void) =>
    mutate((w) => {
      const e = w.entries.find((e) => e.id === id);
      if (e) fn(e);
    });
  const editSet = (entryId: string, id: string, p: Partial<WorkoutSet>) =>
    edit(entryId, (e) => {
      e.sets = e.sets.map((s) => (s.id === id ? { ...s, ...p } : s));
    });
  if (!w)
    return (
      <>
        <Heading title="Workout" />
        <Empty
          title="No active workout"
          description="Choose a program or repeat a previous workout from Today."
          action={
            <Button variant="primary" onClick={() => navigate("Programs")}>
              Choose a workout
            </Button>
          }
        />
      </>
    );
  const done = w.entries.reduce(
      (n, e) => n + e.sets.filter((s) => s.done).length,
      0,
    ),
    total = w.entries.reduce((n, e) => n + e.sets.length, 0),
    restRemaining = (w.restUntil ?? 0) - now;
  const selected = w.entries.find((e) => e.id === replacement);
  const finish = async (save: boolean) => {
    try {
      await change((s) => {
        if (s.active?.id !== w.id)
          throw Error("This session is no longer active.");
        if (save) {
          const session = s.active;
          if (
            session.entries.some((e) =>
              e.sets.some((set) => set.done && set.draft),
            )
          )
            throw Error("Check edited weights and reps before saving.");
          if (!session.entries.some((e) => e.sets.some((x) => x.done)))
            throw Error("Complete at least one set.");
          session.finished = Date.now();
          if (session.pausedAt !== null)
            session.pausedMs += Math.max(
              0,
              session.finished - session.pausedAt,
            );
          session.pausedAt = session.restUntil = null;
          delete session.pausedRest;
          delete session.undo;
          delete session.guide;
          for (const entry of session.entries)
            for (const set of entry.sets) delete set.draft;
          s.history.push(session);
        }
        s.active = null;
      });
      setConfirm(null);
      navigate("Today");
      if (save) showWorkout(w.id);
    } catch {
      setConfirm(null);
    }
  };
  return (
    <>
      {editing ? (
        <>
          <WorkoutHeader
            name={w.name}
            done={done}
            total={total}
            paused={w.pausedAt !== null}
            onPause={() => mutate((w) => pauseOrResume(w))}
          />
          <div className="row workout-editor-actions">
            <Button
              variant="ghost"
              onClick={() => {
                setEditing(false);
                window.scrollTo(0, 0);
              }}
            >
              Back to workout
            </Button>
            <Button variant="primary" onClick={() => setConfirm("finish")}>
              <Flag size={18} /> Finish
            </Button>
          </div>
          <div className="session-progress">
            <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          {w.pausedAt && (
            <div className="notice">
              Workout paused. Resume when you’re ready to log your next set.
            </div>
          )}
          {notice && (
            <div role="status" className="notice">
              {notice}
              <Button variant="ghost" onClick={() => setNotice("")}>
                Dismiss
              </Button>
            </div>
          )}
          <div className="workout-layout">
            <div className="session-exercises">
              {w.entries.map((e, index) => {
                const prior = previous(s, e.exerciseId, e.machineId),
                  machine = s.machines.find((m) => m.id === e.machineId),
                  recommendation = progression(prior, machine?.incrementKg, {
                    fatigue: e.fatigue,
                    max: e.max,
                    targetSets: e.targetSets,
                  });
                return (
                  <Card key={e.id} className="live-exercise">
                    <div className="exercise-top">
                      <span className="number">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div>
                        <h2>{e.exerciseName}</h2>
                        <button
                          className="text-button machine-switch"
                          onClick={() => {
                            if (pending(e)) setReplacement(e.id);
                            else setNotice("All sets are complete.");
                          }}
                        >
                          {e.machineName}
                          <RefreshCw size={14} />
                        </button>
                      </div>
                      <Button
                        variant="icon ghost"
                        aria-label={`History and notes for ${e.exerciseName}`}
                        onClick={() => setExercise(e.exerciseId)}
                      >
                        <BookOpen size={18} />
                      </Button>
                    </div>
                    <div className="exercise-tools">
                      <span className="muscle-tag">
                        {repTarget(e.min, e.max)} reps · {e.rest}s rest
                      </span>
                      <button
                        className="text-button"
                        onClick={() => {
                          if (pending(e)) setReplacement(e.id);
                          else setNotice("All sets are complete.");
                        }}
                      >
                        Machine occupied?
                      </button>
                    </div>
                    {prior && (
                      <p className="previous">
                        LAST TIME{" "}
                        <span>
                          {working(prior)
                            .map(
                              (set) =>
                                `${loadFromKg(set.kg, s.profile.units)} × ${set.reps}`,
                            )
                            .join(" / ")}{" "}
                          {s.profile.units}
                        </span>
                      </p>
                    )}
                    <div className="set-head">
                      <span>SET</span>
                      <span>{s.profile.units.toUpperCase()}</span>
                      <span>REPS</span>
                      <span>RIR</span>
                      <span>DONE</span>
                      <span />
                    </div>
                    {e.sets.map((set, i) => (
                      <div
                        key={set.id}
                        className={`set-row ${set.done ? "completed" : ""}`}
                      >
                        <button
                          className="set-kind"
                          title="Switch warm-up / working set"
                          aria-label={`Set ${i + 1} type: ${set.kind}`}
                          onClick={() =>
                            editSet(e.id, set.id, {
                              kind: set.kind === "work" ? "warmup" : "work",
                            })
                          }
                        >
                          {set.kind === "warmup" ? "W" : i + 1}
                        </button>
                        {(["weight", "reps"] as const).map((key) => (
                          <input
                            key={key + s.profile.units + e.decision}
                            aria-label={
                              e.exerciseName + " set " + (i + 1) + " " + key
                            }
                            inputMode={key === "weight" ? "decimal" : "numeric"}
                            maxLength={key === "weight" ? 7 : 3}
                            placeholder="—"
                            defaultValue={
                              initialDraft(set, s.profile.units)[key]
                            }
                            onFocus={(ev) => ev.target.select()}
                            onChange={(ev) => {
                              const value = ev.target.value;
                              edit(e.id, (entry) => {
                                const current = entry.sets.find(
                                  (x) => x.id === set.id,
                                )!;
                                const draft = {
                                  ...initialDraft(current, s.profile.units),
                                  [key]: value,
                                };
                                const valid = parseDraft(draft);
                                if (valid) {
                                  Object.assign(current, valid, {
                                    unloaded: false,
                                    edited: true,
                                  });
                                  delete current.draft;
                                } else current.draft = draft;
                              });
                            }}
                            onBlur={(ev) => {
                              if (!ev.target.value)
                                setNotice(
                                  "Enter weight and reps, including zero for an unloaded set.",
                                );
                            }}
                          />
                        ))}
                        <input
                          aria-label={`${e.exerciseName} set ${i + 1} RIR`}
                          inputMode="numeric"
                          type="number"
                          min="0"
                          max="10"
                          placeholder="—"
                          defaultValue={set.rir ?? ""}
                          onChange={(v) => {
                            const n =
                              v.target.value === ""
                                ? null
                                : Number(v.target.value);
                            if (n === null || (n >= 0 && n <= 10))
                              editSet(e.id, set.id, { rir: n });
                          }}
                        />
                        <button
                          disabled={!!w.pausedAt}
                          className={`complete-set ${set.done ? "checked" : ""}`}
                          aria-label={`${set.done ? "Uncheck" : "Complete"} ${e.exerciseName} set ${i + 1}`}
                          aria-pressed={set.done}
                          onClick={() => {
                            mutate((w) => {
                              const current = w.entries
                                .find((x) => x.id === e.id)!
                                .sets.find((x) => x.id === set.id)!;
                              if (
                                !current.done &&
                                (!current.reps ||
                                  current.draft ||
                                  current.unloaded)
                              ) {
                                setNotice(
                                  "Enter weight and reps before completing a set.",
                                );
                                return;
                              }
                              if (current.done === set.done)
                                current.done = !current.done;
                              delete w.undo;
                              w.guide = { entryId: e.id, stage: "train" };
                              w.restUntil =
                                current.done &&
                                e.rest &&
                                w.entries.some(pending)
                                  ? Date.now() + e.rest * 1000
                                  : null;
                            });
                          }}
                        >
                          <Check size={20} />
                        </button>
                        <Button
                          variant="icon ghost delete-set"
                          aria-label={`Delete ${e.exerciseName} set ${i + 1}`}
                          onClick={() =>
                            edit(e.id, (e) => {
                              e.sets = e.sets.filter((s) => s.id !== set.id);
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    ))}
                    <div className="row space-top">
                      <Button
                        variant="ghost small-button"
                        onClick={() =>
                          edit(e.id, (e) => {
                            const last = e.sets.at(-1);
                            e.sets.push({
                              id: uid(),
                              kg: last?.kg ?? 0,
                              unloaded: last?.unloaded ?? !last,
                              reps:
                                e.min === e.max ? e.min : (last?.reps ?? e.min),
                              rir: null,
                              kind: "work",
                              done: false,
                            });
                            e.targetSets = e.sets.filter(
                              (s) => s.kind === "work",
                            ).length;
                          })
                        }
                      >
                        <Plus size={16} />
                        Add set
                      </Button>
                      <Button
                        variant="ghost small-button"
                        onClick={() =>
                          edit(e.id, (e) => {
                            e.sets.unshift({
                              id: uid(),
                              kg: 0,
                              unloaded: true,
                              reps: 10,
                              rir: null,
                              kind: "warmup",
                              done: false,
                            });
                          })
                        }
                      >
                        + Warm-up
                      </Button>
                      <div className="row move-controls">
                        <Button
                          variant="icon ghost"
                          aria-label={`Move ${e.exerciseName} up`}
                          disabled={!index}
                          onClick={() =>
                            mutate((w) => {
                              [w.entries[index], w.entries[index - 1]] = [
                                w.entries[index - 1],
                                w.entries[index],
                              ];
                            })
                          }
                        >
                          <ArrowUp size={14} />
                        </Button>
                        <Button
                          variant="icon ghost"
                          aria-label={`Move ${e.exerciseName} down`}
                          disabled={index === w.entries.length - 1}
                          onClick={() =>
                            mutate((w) => {
                              [w.entries[index], w.entries[index + 1]] = [
                                w.entries[index + 1],
                                w.entries[index],
                              ];
                            })
                          }
                        >
                          <ArrowDown size={14} />
                        </Button>
                      </div>
                    </div>
                    <details>
                      <summary>Progression & session details</summary>
                      <p className="small">{recommendation.reason}</p>
                      {recommendation.kg !== null &&
                        e.decision === "pending" && (
                          <div className="row">
                            <Button
                              variant="secondary"
                              onClick={() =>
                                edit(e.id, (e) => {
                                  e.decision = "accepted";
                                  e.suggestionKg = recommendation.kg;
                                  e.sets.forEach((set) => {
                                    if (!set.done && set.kind === "work") {
                                      set.kg = recommendation.kg ?? set.kg;
                                      set.unloaded = false;
                                      delete set.draft;
                                    }
                                  });
                                })
                              }
                            >
                              {recommendation.increase ? "Try" : "Keep"}{" "}
                              {loadFromKg(recommendation.kg!, s.profile.units)}{" "}
                              {s.profile.units}
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() =>
                                edit(e.id, (e) => {
                                  e.decision = "rejected";
                                })
                              }
                            >
                              Choose my own load
                            </Button>
                          </div>
                        )}
                      {e.decision !== "pending" && (
                        <p className="accent small">Suggestion {e.decision}.</p>
                      )}
                      <Field label="Fatigue today">
                        <select
                          value={e.fatigue}
                          onChange={(v) => {
                            const value = v.target.value as Entry["fatigue"];
                            edit(e.id, (e) => {
                              e.fatigue = value;
                            });
                          }}
                        >
                          <option value="normal">Manageable</option>
                          <option value="high">Higher than usual</option>
                        </select>
                      </Field>
                      <Field label="Exercise notes">
                        <textarea
                          defaultValue={e.notes}
                          onChange={(v) => {
                            const value = v.target.value;
                            edit(e.id, (e) => {
                              e.notes = value;
                            });
                          }}
                        />
                      </Field>
                      <Field label="Rest between sets (seconds)">
                        <input
                          type="number"
                          min="0"
                          max="900"
                          defaultValue={e.rest}
                          onChange={(v) => {
                            const n = Number(v.target.value);
                            if (n >= 0 && n <= 900)
                              edit(e.id, (e) => {
                                e.rest = n;
                              });
                          }}
                        />
                      </Field>
                      <Button
                        variant="ghost danger"
                        onClick={() => {
                          if (e.sets.some((s) => s.done)) {
                            setNotice(
                              "Completed sets are preserved. Delete those sets first if you want to remove this exercise.",
                            );
                            return;
                          }
                          mutate((w) => {
                            w.entries = w.entries.filter((x) => x.id !== e.id);
                          });
                        }}
                      >
                        Remove exercise
                      </Button>
                    </details>
                  </Card>
                );
              })}
              <Button variant="secondary full" onClick={() => setAdd(true)}>
                <Plus size={18} />
                Add exercise
              </Button>
              <Card>
                <Field label="Workout notes">
                  <textarea
                    defaultValue={w.notes}
                    placeholder="How did the session feel?"
                    onChange={(e) => {
                      const value = e.target.value;
                      mutate((w) => {
                        w.notes = value;
                      });
                    }}
                  />
                </Field>
                <Button
                  variant="ghost danger"
                  onClick={() => setConfirm("discard")}
                >
                  Discard workout
                </Button>
              </Card>
            </div>
            <aside className="session-aside">
              <Card>
                <span className="eyebrow">YOUR SESSION</span>
                <h3>{done} sets complete</h3>
                {w.entries.map((e) => (
                  <div className="checklist-line" key={e.id}>
                    <Check
                      size={15}
                      className={
                        e.sets.length && e.sets.every((s) => s.done)
                          ? "accent"
                          : "muted"
                      }
                    />
                    <span>{e.machineName}</span>
                  </div>
                ))}
              </Card>
            </aside>
          </div>
          {restRemaining > 0 && (
            <div
              className={`rest-timer ${restRemaining <= 0 ? "ready" : ""}`}
              role="status"
            >
              <Timer size={20} />
              <div>
                <strong>
                  {restRemaining > 0
                    ? clock(restRemaining)
                    : "Ready for your next set"}
                </strong>
              </div>
              <Button
                variant="ghost"
                onClick={() =>
                  mutate((w) => {
                    w.restUntil =
                      Math.max(Date.now(), w.restUntil ?? 0) + 30000;
                  })
                }
              >
                +30s
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  mutate((w) => {
                    w.restUntil = null;
                  })
                }
              >
                {restRemaining > 0 ? "Skip" : "Done"}
              </Button>
            </div>
          )}
        </>
      ) : (
        <GuidedWorkout
          state={s}
          now={Math.max(now, Date.now())}
          onEdit={() => {
            setEditing(true);
            window.scrollTo(0, 0);
          }}
          onReplace={setReplacement}
          onSave={() => finish(true)}
          onLeave={() => navigate("Today")}
          onFinish={() => setConfirm("finish")}
          onDiscard={() => setConfirm("discard")}
        />
      )}
      {exercise && (
        <ExerciseDetail
          state={s}
          id={exercise}
          onClose={() => setExercise(null)}
        />
      )}
      {selected && (
        <Swap s={s} entry={selected} onClose={() => setReplacement(null)} />
      )}
      {add && (
        <Modal title="Add an exercise" onClose={() => setAdd(false)}>
          <Field label="Exercise">
            <select value={addId} onChange={(e) => setAddId(e.target.value)}>
              {s.exercises
                .filter((e) => !e.archived)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
            </select>
          </Field>
          <Button
            variant="primary"
            onClick={async () => {
              await changeActive(w.id, (workout) => {
                workout.entries.push(
                  newEntry(s, {
                    id: uid(),
                    exerciseId: addId,
                    machineId: defaultMachine(s, addId),
                    sets: 4,
                    min: 10,
                    max: 10,
                    rest: s.profile.rest,
                  }),
                );
              });
              setAdd(false);
            }}
          >
            Add to session
          </Button>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={
            confirm === "finish"
              ? "Finish your session?"
              : "Discard this session?"
          }
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm === "finish"
              ? `${done} of ${total} sets completed. Only checked sets count toward progress. Unfinished sets remain visible in history.`
              : "This removes the active session. Your previously completed workouts remain saved."}
          </p>
          <div className="actions">
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Keep training
            </Button>
            <Button
              variant={confirm === "finish" ? "primary" : "danger"}
              disabled={confirm === "finish" && !done}
              onClick={() => void finish(confirm === "finish")}
            >
              {confirm === "finish" ? "Save workout" : "Discard session"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

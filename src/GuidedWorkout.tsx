import { useEffect, useRef, useState } from "react";
import {
  Check,
  Pause,
  Play,
  Undo2,
  ArrowRight,
  Plus,
  Minus,
} from "lucide-react";
import {
  type State,
  type Workout,
  type Entry,
  type WorkoutSet,
  loadFromKg,
} from "./model";
import { changeActive } from "./db";
import {
  completeGuidedSet,
  continueGuide,
  guidePosition,
  undoGuidedSet,
  initialDraft,
  parseDraft,
  pauseOrResume,
  pending,
  type Draft,
} from "./guide";
import { previous, working, progression } from "./logic";
import { MachineVisual } from "./MachineVisual";
import { WorkoutHeader } from "./WorkoutHeader";
import { Button, Modal } from "./ui";

type Action = (fn: (w: Workout) => void) => Promise<boolean>;
function LogSet({
  s,
  entry,
  set,
  busy,
  act,
}: {
  s: State;
  entry: Entry;
  set: WorkoutSet;
  busy: boolean;
  act: Action;
}) {
  const unit = s.profile.units;
  const [draft, setDraft] = useState(() => initialDraft(set, unit));
  const [failed, setFailed] = useState(false);
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) setDraft(initialDraft(set, unit));
  }, [set, unit]);
  const active = s.active!;
  const valid = parseDraft(draft);
  const machine = s.machines.find((m) => m.id === entry.machineId);
  const prior = previous(s, entry.exerciseId, entry.machineId);
  const last = prior && working(prior);
  const index = entry.sets.indexOf(set);
  const prev = last?.[index] ?? last?.at(-1);
  const suggestion = progression(prior, machine?.incrementKg, {
    max: entry.max,
    targetSets: entry.targetSets,
    fatigue: entry.fatigue,
  });
  const [decision, setDecision] = useState<Entry["decision"]>(entry.decision);
  const adjust = (patch: Partial<Draft>, accept = false) => {
    const next = { ...draft, ...patch };
    typed.current = true;
    setFailed(false);
    setDraft(next);
    const choice = accept
      ? "accepted"
      : patch.weight !== undefined && suggestion.increase
        ? "rejected"
        : decision;
    setDecision(choice);
    void changeActive(
      active.id,
      (w) => {
        const pos = guidePosition(w);
        if (
          pos.entry?.id === entry.id &&
          pos.set?.id === set.id &&
          !w.pausedAt
        ) {
          pos.set.draft = next;
          pos.entry.decision = choice;
        }
      },
      false,
    ).catch(() => {});
  };
  const field = (key: "weight" | "reps") => {
    const load = key === "weight",
      label = load ? "Set weight" : "Reps completed";
    const step = load
      ? machine
        ? loadFromKg(machine.incrementKg, unit)
        : 1
      : 1;
    const shift = (dir: number) =>
      adjust({
        [key]: String(
          Math.min(
            load ? 2000 : 200,
            Math.max(
              load ? 0 : 1,
              Math.round(
                ((Number(draft[key].replace(",", ".")) || 0) + dir * step) *
                  100,
              ) / 100,
            ),
          ),
        ),
      });
    return (
      <div className="log-number">
        <label htmlFor={key}>{load ? "Weight (" + unit + ")" : "Reps"}</label>
        <div>
          <button aria-label={"Decrease " + key} onClick={() => shift(-1)}>
            <Minus size={18} />
          </button>
          <input
            className={draft[key].length > 4 ? "wide-load" : ""}
            id={key}
            inputMode={load ? "decimal" : "numeric"}
            autoComplete="off"
            maxLength={load ? 7 : 3}
            aria-label={label}
            placeholder="—"
            value={draft[key]}
            onFocus={(e) => e.target.select()}
            onChange={(e) => adjust({ [key]: e.target.value })}
          />
          <button aria-label={"Increase " + key} onClick={() => shift(1)}>
            <Plus size={18} />
          </button>
        </div>
      </div>
    );
  };
  return (
    <>
      <div className="reference">
        {prev && (
          <span>
            Last time · {loadFromKg(prev.kg, unit)} {unit} × {prev.reps}
          </span>
        )}
        {index === 0 &&
          suggestion.increase &&
          suggestion.kg !== null &&
          decision === "pending" && (
            <Button
              variant="ghost"
              onClick={() =>
                adjust(
                  { weight: String(loadFromKg(suggestion.kg!, unit)) },
                  true,
                )
              }
            >
              Try {loadFromKg(suggestion.kg, unit)} {unit}
            </Button>
          )}
      </div>
      <div className="row set-line" aria-live="polite">
        <h3>
          {set.kind === "warmup" ? "Warm-up · " : ""}Set {index + 1} of{" "}
          {entry.sets.length}
        </h3>
        <div className="dots" aria-hidden="true">
          {entry.sets.map((x) => (
            <span
              key={x.id}
              className={x.done ? "filled" : x === set ? "current" : ""}
            />
          ))}
        </div>
      </div>
      <div className="log-fields">
        {field("weight")}
        {field("reps")}
      </div>
      {!valid && draft.weight !== "" && (
        <small role="status">Enter 0–2000 {unit} and 1–200 whole reps.</small>
      )}
      <Button
        variant="primary large full"
        disabled={busy || !valid}
        onClick={async () => {
          const saved = await act((w) =>
            completeGuidedSet(w, entry.id, set.id, Date.now(), draft),
          );
          setFailed(!saved);
        }}
      >
        <Check size={22} />
        {failed ? "Retry set" : "Set complete"}
      </Button>
    </>
  );
}

export function GuidedWorkout({
  state: s,
  now,
  onEdit,
  onReplace,
  onFinish,
  onSave,
  onDiscard,
  onLeave,
}: {
  state: State;
  now: number;
  onEdit: () => void;
  onReplace: (id: string) => void;
  onFinish: () => void;
  onSave: () => Promise<void>;
  onDiscard: () => void;
  onLeave: () => void;
}) {
  const w = s.active!;
  const [busy, setBusy] = useState(false),
    [plan, setPlan] = useState(false);
  const { entry, set } = guidePosition(w);
  const paused = w.pausedAt !== null;
  const done = w.entries.reduce(
    (n, e) => n + e.sets.filter((x) => x.done).length,
    0,
  );
  const total = w.entries.reduce((n, e) => n + e.sets.length, 0);
  const remaining = Math.max(0, Math.ceil(((w.restUntil ?? 0) - now) / 1000));
  const phase = paused
    ? "paused"
    : !entry
      ? "finish"
      : remaining
        ? "rest"
        : "train";
  const ref = useRef<HTMLDivElement>(null);
  const priorPhase = useRef(phase + set?.id);
  const [guard, setGuard] = useState(false);
  useEffect(() => {
    const changed = priorPhase.current !== phase + set?.id;
    priorPhase.current = phase + set?.id;
    if (changed || phase === "train") {
      ref.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    if (changed) {
      setGuard(true);
      const t = setTimeout(() => setGuard(false), 300);
      return () => clearTimeout(t);
    }
    setGuard(false);
  }, [phase, set?.id]);
  const act: Action = async (fn) => {
    if (busy) return false;
    setBusy(true);
    try {
      await changeActive(w.id, fn);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  };
  const jump = async (id: string) => {
    await act((w) => {
      w.restUntil = null;
      w.guide = { entryId: id, stage: "train" };
    });
    setPlan(false);
  };
  const machine = s.machines.find((m) => m.id === entry?.machineId);
  const undo =
    w.undo || w.guide?.lastSetId ? (
      <Button
        variant="ghost"
        disabled={busy || guard}
        onClick={() => void act(undoGuidedSet)}
      >
        <Undo2 size={17} />
        Undo last set
      </Button>
    ) : null;
  const list = (
    <div className="guide-plan-list">
      {w.entries.map((e) => (
        <button
          key={e.id}
          className={"guide-plan-item" + (e === entry ? " selected" : "")}
          disabled={busy || paused || !pending(e)}
          onClick={() => void jump(e.id)}
        >
          <MachineVisual
            compact
            machine={s.machines.find((m) => m.id === e.machineId)}
          />
          <span>
            <strong>{e.exerciseName}</strong>
            {e.machineName !== e.exerciseName && <small>{e.machineName}</small>}
          </span>
          {pending(e) ? (
            <small>
              {e.sets.filter((x) => x.done).length}/{e.sets.length}
            </small>
          ) : (
            <Check className="accent" size={17} />
          )}
        </button>
      ))}
    </div>
  );
  const art = (
    <div className="equipment-hero">
      <MachineVisual machine={machine} />
      {entry?.machineName !== entry?.exerciseName && (
        <strong>{entry?.machineName}</strong>
      )}
    </div>
  );
  const options = (
    <>
      <Button
        variant="secondary full"
        onClick={() => {
          setPlan(false);
          onEdit();
        }}
      >
        Edit workout
      </Button>
      <div className="row">
        <Button
          variant="ghost"
          disabled={!done || busy}
          onClick={() => {
            setPlan(false);
            onFinish();
          }}
        >
          Finish early
        </Button>
        <Button
          variant="ghost danger"
          onClick={() => {
            setPlan(false);
            onDiscard();
          }}
        >
          Discard workout
        </Button>
      </div>
    </>
  );
  return (
    <div className="focus-workout">
      <WorkoutHeader
        name={w.name}
        done={done}
        total={total}
        paused={paused}
        busy={busy}
        onPlan={() => setPlan(true)}
        onPause={() => void act((w) => pauseOrResume(w))}
      />
      <div
        className="session-progress"
        role="progressbar"
        aria-label="Workout progress"
        aria-valuenow={done}
        aria-valuemax={total || 1}
      >
        <span style={{ width: (total ? (100 * done) / total : 0) + "%" }} />
      </div>
      <div className="focus-layout">
        <div
          className="focus-stage"
          ref={ref}
          tabIndex={-1}
          aria-label={
            paused
              ? "Paused"
              : remaining
                ? "Rest"
                : entry && set
                  ? entry.exerciseName +
                    ", set " +
                    (entry.sets.indexOf(set) + 1)
                  : "Review workout"
          }
          role="region"
        >
          {paused ? (
            <>
              <div className="focus-middle">
                <Pause className="accent" />
                <h2>Paused</h2>
                {entry && (
                  <>
                    <strong>{entry.exerciseName}</strong>
                    {art}
                  </>
                )}
              </div>
              <Button
                variant="primary large full"
                disabled={busy}
                onClick={() => void act((w) => pauseOrResume(w))}
              >
                <Play size={18} />
                Resume workout
              </Button>
              <Button variant="ghost" onClick={onLeave}>
                Back to Today
              </Button>
            </>
          ) : !entry || !set ? (
            <>
              <h2>{done ? "All sets complete" : "No sets planned"}</h2>
              {list}
              {done ? (
                <Button
                  variant="primary large full"
                  disabled={busy || guard}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onSave();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Save workout
                  <ArrowRight size={18} />
                </Button>
              ) : (
                <Button variant="secondary" onClick={onEdit}>
                  Edit workout
                </Button>
              )}
              {undo}
            </>
          ) : remaining > 0 ? (
            <>
              <div className="focus-middle">
                <h2 className="accent">Rest</h2>
                <div
                  className="rest-clock"
                  style={
                    {
                      "--time":
                        Math.min(
                          100,
                          (100 * remaining) /
                            (w.entries.find((e) => e.id === w.undo?.entryId)
                              ?.rest ||
                              entry.rest ||
                              1),
                        ) + "%",
                    } as React.CSSProperties
                  }
                >
                  <strong>
                    {Math.floor(remaining / 60)}:
                    {String(remaining % 60).padStart(2, "0")}
                  </strong>
                </div>
              </div>
              <div className="next-set">
                <MachineVisual machine={machine} compact />
                <div>
                  <strong>{entry.exerciseName}</strong>
                  <small>
                    Set {entry.sets.indexOf(set) + 1} of {entry.sets.length} ·{" "}
                    {set.unloaded
                      ? ""
                      : loadFromKg(set.kg, s.profile.units) +
                        " " +
                        s.profile.units +
                        " × "}
                    {set.reps}
                    {set.unloaded ? " reps" : ""}
                  </small>
                </div>
              </div>
              <div className="row rest-tools">
                <Button
                  variant="secondary"
                  disabled={busy || guard}
                  onClick={() =>
                    void act((w) => {
                      w.restUntil =
                        Math.max(w.restUntil ?? 0, Date.now()) + 30000;
                    })
                  }
                >
                  +30 sec
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || guard}
                  onClick={() => void act(continueGuide)}
                >
                  Skip rest
                </Button>
              </div>
              {undo}
            </>
          ) : (
            <>
              <div className="row">
                <h2>{entry.exerciseName}</h2>
                <Button variant="ghost" onClick={() => onReplace(entry.id)}>
                  {machine ? "Busy?" : "Choose equipment"}
                </Button>
              </div>
              {art}
              <LogSet
                key={entry.id + set.id + s.profile.units}
                s={s}
                entry={entry}
                set={set}
                busy={busy || guard}
                act={act}
              />
              <div className="undo-line">{undo}</div>
            </>
          )}
        </div>
        {entry && (
          <aside className="desk-plan" aria-label="Session order">
            {list}
            {options}
          </aside>
        )}
      </div>
      {plan && (
        <Modal title="Workout plan" onClose={() => setPlan(false)}>
          {list}
          {options}
        </Modal>
      )}
    </div>
  );
}

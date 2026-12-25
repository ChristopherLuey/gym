import { useState } from "react";
import { ArrowRight, Check, Dumbbell, ChevronLeft } from "lucide-react";
import {
  type State,
  type Profile,
  days,
  toKg,
  fromKg,
  uid,
  localDay,
} from "./model";
import { MachineVisual } from "./MachineVisual";
import { Modal } from "./ui";
import { change, importState, decodeBackup, backupLimit } from "./db";
import { Button, Field } from "./ui";
export function Onboarding({ state }: { state: State }) {
  const [restore, setRestore] = useState<State | null>(null),
    [issue, setIssue] = useState(""),
    [step, setStep] = useState(0),
    [profile, setProfile] = useState<Profile>(state.profile),
    [weight, setWeight] = useState(""),
    [target, setTarget] = useState(""),
    [selected, setSelected] = useState(
      state.machines.filter((m) => !m.archived).map((m) => m.id),
    ),
    [busy, setBusy] = useState(false);
  const patch = (p: Partial<Profile>) => setProfile({ ...profile, ...p });
  const finish = async () => {
    setBusy(true);
    try {
      await change((s) => {
        s.profile = {
          ...profile,
          targetKg: target ? toKg(Number(target), profile.units) : null,
          onboarded: true,
          createdAt: Date.now(),
        };
        if (weight)
          s.weights.push({
            id: uid(),
            date: localDay(),
            kg: toKg(Number(weight), profile.units),
          });
        s.machines.forEach((m) => (m.archived = !selected.includes(m.id)));
        s.programs.forEach((p, i) => {
          p.days = profile.days.filter((_, index) => index % 3 === i);
          p.items.forEach((item) => {
            if (!selected.includes(item.machineId)) item.machineId = "";
          });
        });
      });
      void navigator.storage?.persist?.().catch(() => {});
    } catch {
      setIssue("Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="onboarding">
      <div className="onboard-brand">
        <Dumbbell />
        <b>
          GYM<span>.</span>
        </b>
      </div>
      <div className="onboard-card">
        <div className="step-dots">
          {[0, 1, 2].map((n) => (
            <span key={n} className={step >= n ? "active" : ""} />
          ))}
        </div>
        <div className="eyebrow">STEP {step + 1} / 3</div>
        <h1>{["Profile", "Schedule & equipment", "Your program"][step]}</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (step < 2) {
              setStep(step + 1);
              window.scrollTo(0, 0);
            } else void finish();
          }}
        >
          {step === 0 && (
            <>
              <details>
                <summary>Name</summary>
                <Field label="Name">
                  <input
                    value={profile.name}
                    onChange={(e) => patch({ name: e.target.value })}
                    maxLength={80}
                  />
                </Field>
              </details>
              <div className="form-grid">
                <Field label="Units">
                  <select
                    value={profile.units}
                    onChange={(e) => {
                      const units = e.target.value as Profile["units"];
                      if (weight)
                        setWeight(
                          String(
                            fromKg(toKg(Number(weight), profile.units), units),
                          ),
                        );
                      if (target)
                        setTarget(
                          String(
                            fromKg(toKg(Number(target), profile.units), units),
                          ),
                        );
                      patch({ units });
                    }}
                  >
                    <option value="lb">Pounds (lb)</option>
                    <option value="kg">Kilograms (kg)</option>
                  </select>
                </Field>
                <Field
                  label={`Current weight (${profile.units})`}
                  hint="Optional"
                >
                  <input
                    type="number"
                    min="20"
                    max={profile.units === "kg" ? 500 : 1100}
                    step="0.1"
                    inputMode="decimal"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    placeholder="Your current weight"
                  />
                </Field>
                <Field label={`Target weight (${profile.units})`}>
                  <input
                    type="number"
                    min="20"
                    max={profile.units === "kg" ? 500 : 1100}
                    step="0.1"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    placeholder="Optional"
                  />
                </Field>
                <Field label="Experience">
                  <select
                    value={profile.experience}
                    onChange={(e) =>
                      patch({
                        experience: e.target.value as Profile["experience"],
                      })
                    }
                  >
                    <option value="beginner">New to lifting</option>
                    <option value="returning">Returning to training</option>
                    <option value="experienced">Training consistently</option>
                  </select>
                </Field>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <Field label="Training days">
                <div className="days">
                  {days.map((d, i) => (
                    <button
                      type="button"
                      key={d}
                      aria-pressed={profile.days.includes(i)}
                      className={profile.days.includes(i) ? "selected" : ""}
                      onClick={() =>
                        patch({
                          days: profile.days.includes(i)
                            ? profile.days.length > 1
                              ? profile.days.filter((x) => x !== i)
                              : profile.days
                            : [...profile.days, i].sort(),
                        })
                      }
                    >
                      {d.slice(0, 3)}
                    </button>
                  ))}
                </div>
              </Field>
              <details>
                <summary>Equipment and session length</summary>
                <Field label="Session length">
                  <select
                    value={profile.minutes}
                    onChange={(e) => patch({ minutes: Number(e.target.value) })}
                  >
                    {[30, 45, 60, 75, 90].map((n) => (
                      <option key={n} value={n}>
                        {n} minutes
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Organize machines by (optional)">
                  <select
                    value={profile.equipmentGroup}
                    onChange={(e) =>
                      patch({
                        equipmentGroup: e.target
                          .value as Profile["equipmentGroup"],
                      })
                    }
                  >
                    <option value="none">Simple equipment list</option>
                    <option value="area">Gym area</option>
                    <option value="type">Equipment type</option>
                    <option value="muscle">Muscle group</option>
                  </select>
                </Field>
                <Field
                  label="Available equipment"
                  hint="Select what’s available."
                >
                  <div className="check-grid">
                    {state.machines.map((m) => (
                      <label key={m.id} className="check-option">
                        <input
                          type="checkbox"
                          checked={selected.includes(m.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, m.id]
                                : selected.filter((x) => x !== m.id),
                            )
                          }
                        />
                        {m.name}
                      </label>
                    ))}
                  </div>
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setSelected(state.machines.map((m) => m.id));
                    setStep(2);
                  }}
                >
                  Skip machine setup
                </Button>
              </details>
            </>
          )}
          {step === 2 && (
            <>
              <div className="week-preview">
                {state.programs.map((p, i) => (
                  <details key={p.id} open={i === 0}>
                    <summary>
                      {p.name} ·{" "}
                      {profile.days
                        .filter((_, n) => n % 3 === i)
                        .map((d) => days[d].slice(0, 3))
                        .join(", ") || "Unscheduled"}
                    </summary>
                    {p.items.map((item) => {
                      const m = state.machines.find(
                        (m) =>
                          m.id === item.machineId && selected.includes(m.id),
                      );
                      return (
                        <div className="preview-lift" key={item.id}>
                          <MachineVisual machine={m} compact />
                          <span>
                            {
                              state.exercises.find(
                                (e) => e.id === item.exerciseId,
                              )?.name
                            }
                            <small>{m?.name ?? "Choose later"}</small>
                          </span>
                          <small>4 × 10</small>
                        </div>
                      );
                    })}
                  </details>
                ))}
              </div>
            </>
          )}
          <div className="actions">
            {step > 0 && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep(step - 1)}
              >
                <ChevronLeft size={18} />
                Back
              </Button>
            )}
            <Button variant="primary" disabled={busy}>
              {step < 2 ? "Continue" : "Get started"}
              {step < 2 ? <ArrowRight size={18} /> : <Check size={18} />}
            </Button>
          </div>
        </form>
        {step === 0 && (
          <label className="button ghost file-button">
            Restore backup
            <input
              aria-label="Restore backup"
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  if (file.size > backupLimit)
                    throw Error("Backup exceeds 100 MB.");
                  setRestore(decodeBackup(await file.text()));
                  setIssue("");
                } catch {
                  setIssue("Choose a valid GYM backup under 100 MB.");
                }
              }}
            />
          </label>
        )}
        {issue && <p role="alert">{issue}</p>}
        {restore && (
          <Modal title="Restore backup?" onClose={() => setRestore(null)}>
            <p>
              {restore.history.length} workouts · {restore.machines.length}{" "}
              machines{restore.active ? " · Active workout" : ""}
            </p>
            <Button
              variant="primary full"
              onClick={() =>
                void importState(restore).catch(() => {
                  setRestore(null);
                  setIssue("Could not restore this backup.");
                })
              }
            >
              Restore on this device
            </Button>
          </Modal>
        )}
      </div>
    </div>
  );
}

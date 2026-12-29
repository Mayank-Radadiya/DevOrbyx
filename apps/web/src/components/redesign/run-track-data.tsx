"use client";

import {
  useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent,
} from "react";
import { Check, Clock, Clock3, OctagonAlert, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DiffEvidence } from "./diff-evidence";
import { SegmentedControl } from "./segmented-control";
import { SpendCapMeter } from "./spend-cap-meter";
import type { StepState, TrackStep } from "./run-track";
import { scenarios, choices, exampleEvidence, type Scenario } from "./run-track-scenarios";

const statusStyles = {
  passed: { label: "Passed", icon: Check, tone: "bg-tint-success text-success" },
  queued: { label: "Queued", icon: Clock3, tone: "bg-surface text-text-muted" },
  paused: { label: "Paused", icon: Pause, tone: "bg-tint-warning text-warning" },
  waiting: { label: "Awaiting approval", icon: Clock, tone: "bg-tint-warning text-warning" },
  blocked: { label: "Blocked", icon: OctagonAlert, tone: "bg-tint-danger text-danger" },
  running: { label: "Running", icon: Play, tone: "bg-tint-accent text-primary" },
  unknown: { label: "Unknown", icon: null, tone: "bg-panel text-text-muted" },
  unreached: { label: "Not reached", icon: null, tone: "bg-panel text-text-muted" },
};

interface InspectorProps {
  steps: readonly TrackStep[];
  current: number;
  labels: readonly string[];
  className?: string;
}

interface TrackListProps extends InspectorProps {
  selected: number;
  onInspect: (index: number) => void;
  extra?: React.ReactNode;
}

const reached = (step: TrackStep) => step.state !== "unknown" && step.state !== "unreached";

function TrackList({ steps, current, labels, selected, onInspect, extra }: TrackListProps) {
  const id = useId();
  const list = useRef<HTMLOListElement>(null);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const available = steps.flatMap((step, index) => reached(step) ? [index] : []);
  const tabStop = focusIndex !== null && available.includes(focusIndex) ? focusIndex : selected;

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const position = available.indexOf(index);
    const targets: Partial<Record<string, number>> = {
      ArrowUp: Math.max(0, position - 1), ArrowLeft: Math.max(0, position - 1),
      ArrowDown: Math.min(available.length - 1, position + 1),
      ArrowRight: Math.min(available.length - 1, position + 1),
      Home: 0, End: available.length - 1,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    list.current?.querySelector<HTMLButtonElement>(`[data-position="${available[next]}"]`)?.focus();
  }

  return (
    <ol ref={list} aria-label="Run stages" className="min-w-0">
      {steps.map((step, index) => {
        const { label, icon: Icon, tone } = statusStyles[step.state];
        const expanded = index === selected && reached(step);
        const next = steps[index + 1];
        const traveled = reached(step) && next && reached(next) && step.state !== "blocked" && index < current;
        const row = (
          <>
            <span aria-hidden="true" className={cn("relative z-10 grid size-[1.375rem] place-items-center rounded-full border border-border-control", tone)}>
              {Icon && <Icon className="size-3" />}
            </span>
            <span className="min-w-0 font-medium wrap-anywhere">{labels[index]}</span>
            <span className={cn("rounded-sm px-1.5 py-0.5 text-end text-meta wrap-anywhere", tone)}>{step.statusLabel ?? label}</span>
          </>
        );
        const rowClass = "relative grid min-h-(--target) w-full min-w-0 grid-cols-[1.375rem_minmax(0,1fr)_fit-content(54%)] items-center gap-2 rounded-md pe-1 text-start text-caption";
        return (
          <li key={labels[index]} className="relative min-w-0">
            {next && (
              <span aria-hidden="true" className={cn(
                "pointer-events-none absolute start-[0.625rem] top-[calc(var(--target)/2)] bottom-[calc(var(--target)/-2)] w-0.5",
                traveled ? "bg-brand-blue" : "bg-hairline"
              )} />
            )}
            {reached(step) ? (
              <button
                type="button"
                data-position={index}
                tabIndex={index === tabStop ? 0 : -1}
                aria-current={index === current ? "step" : undefined}
                aria-controls={expanded ? id : undefined}
                aria-expanded={expanded}
                onFocus={() => setFocusIndex(index)}
                onKeyDown={(event) => moveFocus(event, index)}
                onClick={() => onInspect(index)}
                className={cn(rowClass, "hover:bg-surface-hover aria-expanded:bg-surface-hover")}
              >
                {row}
              </button>
            ) : <div className={cn(rowClass, "text-text-muted")}>{row}</div>}
            {expanded && (
              <div id={id} role="region" aria-label={`${labels[index]} evidence`} className="relative ms-7 mt-1 mb-2 grid min-w-0 gap-2 rounded-md bg-evidence-surface p-3 text-caption wrap-anywhere">
                {step.evidence ? (
                  <>
                    <p className="font-medium">{step.evidence.title}</p>
                    {step.evidence.description && <p className="text-text-muted">{step.evidence.description}</p>}
                    {step.evidence.fields && (
                      <dl className="flex flex-wrap gap-x-4 gap-y-2">
                        {step.evidence.fields.map(({ label: field, value, code }) => (
                          <div key={field} className="min-w-0">
                            <dt className="text-text-muted">{field}</dt>
                            <dd>{code ? <code translate="no">{value}</code> : value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {step.evidence.diff && <DiffEvidence {...step.evidence.diff} />}
                  </>
                ) : <p className="text-text-muted">No evidence recorded for this stage.</p>}
                {extra}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Displays the exact member verdict while allowing inspection of recorded stages. */
export function MemberInspector({ steps, current, labels, status, className }: InspectorProps & { status: string }) {
  const [inspected, setInspected] = useState<number | null>(null);
  const selected = inspected !== null && reached(steps[inspected]) ? inspected : current;
  return (
    <section aria-label="Run track" className={cn("grid min-w-0 gap-2 rounded-xl border border-hairline bg-panel p-3 shadow-[var(--shadow-card)]", className)}>
      <p role="status" className="text-caption font-medium">{status}</p>
      <TrackList steps={steps} current={current} labels={labels} selected={selected} onInspect={setInspected} />
    </section>
  );
}

const cadence = 320;
const hold = 700;
const motionQuery = "(prefers-reduced-motion: reduce)";

const reducedMotion = () => window.matchMedia(motionQuery).matches;
const serverMotion = () => false;

/** Plays one synthetic scenario with interruptible stage and budget timing. */
export function SimulationInspector({ labels, className }: Pick<InspectorProps, "labels" | "className">) {
  const [scenario, setScenario] = useState<Scenario>("safe");
  const [frame, setFrame] = useState({ index: 0, done: false });
  const [paused, setPaused] = useState(false);
  const [inspected, setInspected] = useState<number | null>(null);
  const [replay, setReplay] = useState(0);
  const remaining = useRef<number | null>(null);
  const deadline = useRef(0);
  const fillRef = useRef<HTMLSpanElement>(null);
  const subscribeMotion = useCallback((notify: () => void) => {
    const query = window.matchMedia(motionQuery);
    function onChange() {
      setFrame((previous) => ({ ...previous, done: true }));
      notify();
    }
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  const reduce = useSyncExternalStore(subscribeMotion, reducedMotion, serverMotion);
  const { end, verdict } = scenarios[scenario];
  const done = reduce || frame.done;
  const current = done ? end : frame.index;
  const selected = inspected ?? current;
  const filling = !done && scenario === "budget" && current === end;

  useEffect(() => {
    if (done || paused) return;
    const duration = remaining.current ?? (filling ? hold : cadence + (current === 3 ? hold : 0));
    deadline.current = performance.now() + duration;
    const timer = window.setTimeout(() => {
      remaining.current = null;
      const next = Math.min(current + 1, end);
      setFrame({ index: next, done: next === end && (scenario !== "budget" || filling) });
    }, duration);
    return () => window.clearTimeout(timer);
  }, [current, done, end, filling, paused, replay, scenario]);

  useEffect(() => {
    if (!filling || selected !== current || !fillRef.current?.animate) return;
    const fill = fillRef.current;
    const easing = getComputedStyle(fill).getPropertyValue("--ease-out-cubic").trim();
    const animation = fill.animate([{ transform: "scaleX(.84)" }, { transform: "scaleX(1)" }], {
      duration: hold, easing: easing || "ease-out", fill: "both",
    });
    animation.currentTime = hold - (remaining.current ?? hold);
    if (paused) animation.pause();
    return () => animation.cancel();
  }, [current, filling, paused, replay, selected]);

  function start(value: Scenario) {
    remaining.current = null;
    setScenario(value);
    setFrame({ index: 0, done: reduce });
    setInspected(null);
    setPaused(false);
    setReplay((count) => count + 1);
  }

  function pause() {
    if (done || paused) return;
    remaining.current = Math.max(0, deadline.current - performance.now());
    setPaused(true);
  }

  const steps = labels.map((_, index): TrackStep => {
    const state: StepState = index > current ? "unreached"
      : index < current ? "passed"
      : done ? (scenario === "safe" ? "passed" : "blocked")
      : index === 3 ? "waiting" : "running";
    return { state, evidence: state === "unreached" ? undefined : exampleEvidence(scenario, state, index) };
  });

  return (
    <section aria-label="Simulated run track" className={cn("grid min-w-0 gap-3 rounded-xl border border-hairline bg-panel p-3 shadow-[var(--shadow-card)]", className)}>
      <SegmentedControl label="Simulation scenario" options={choices} value={scenario} onValueChange={start} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
        <div>
          <p className="text-meta text-text-muted">Simulated run</p>
          <p className="text-caption font-medium">{done ? verdict : `${paused ? "Paused · " : ""}${labels[current]}`}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="size-(--target)" aria-label={paused ? "Resume run" : "Pause run"} aria-disabled={done} onClick={() => {
            if (done) return;
            if (paused) { setInspected(null); setPaused(false); }
            else pause();
          }}>{paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}</Button>
          <Button variant="ghost" size="icon" className="size-(--target)" aria-label="Replay run" onClick={() => start(scenario)}><RotateCcw aria-hidden="true" /></Button>
        </div>
      </div>
      <TrackList steps={steps} current={current} labels={labels} selected={selected} onInspect={(index) => {
        pause();
        setInspected(index);
      }} extra={scenario === "budget" && selected === 4 ? (
        <>
          <SpendCapMeter spent={done ? 500 : 420} cap={500} label="Simulated monthly cap" fillRef={fillRef} />
          {done && <p className="text-danger">$10.00 refused</p>}
        </>
      ) : undefined} />
      <p role="status" className="sr-only">{done ? `${scenarios[scenario].label}. ${verdict}.` : ""}</p>
    </section>
  );
}

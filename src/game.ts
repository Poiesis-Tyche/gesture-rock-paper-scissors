import type { Gesture, GestureLabel, Outcome } from "./types";

export const COUNTDOWN_FROM = 3;
export const COUNTDOWN_STEP_MS = 1000;
export const CAPTURE_TIMEOUT_MS = 1000;

const GESTURES: Gesture[] = ["rock", "scissors", "paper"];

export interface Scores {
  win: number;
  lose: number;
  tie: number;
}

export interface RoundState {
  phase: "idle" | "countdown" | "capture" | "result";
  countdown: 3 | 2 | 1 | null;
  cpu: Gesture | null;
  revealedCpu: Gesture | null;
  user: Gesture | null;
  outcome: Outcome | null;
  scores: Scores;
  locked: boolean;
  startedAt: number | null;
  samples: GestureLabel[];
  roundToken: number;
}

export function createRoundState(): RoundState {
  return {
    phase: "idle",
    countdown: null,
    cpu: null,
    revealedCpu: null,
    user: null,
    outcome: null,
    scores: { win: 0, lose: 0, tie: 0 },
    locked: false,
    startedAt: null,
    samples: [],
    roundToken: 0,
  };
}

export function pickGesture(rng: () => number): Gesture {
  const index = Math.min(GESTURES.length - 1, Math.floor(rng() * GESTURES.length));
  return GESTURES[index] ?? "rock";
}

export function judge(user: Gesture, cpu: Gesture): Exclude<Outcome, "retry"> {
  if (user === cpu) return "tie";
  const beats: Record<Gesture, Gesture> = {
    rock: "scissors",
    scissors: "paper",
    paper: "rock",
  };
  return beats[user] === cpu ? "win" : "lose";
}

export function startRound(state: RoundState, now: number, rng: () => number): RoundState {
  if (state.phase === "countdown" || state.phase === "capture") return state;
  return {
    ...state,
    phase: "countdown",
    countdown: 3,
    cpu: pickGesture(rng),
    revealedCpu: null,
    user: null,
    outcome: null,
    locked: true,
    startedAt: now,
    samples: [],
    roundToken: state.roundToken + 1,
  };
}

export function tickRound(state: RoundState, now: number, sample: GestureLabel | null): RoundState {
  if ((state.phase !== "countdown" && state.phase !== "capture") || state.startedAt === null) return state;
  const elapsed = now - state.startedAt;
  const countdownEnd = COUNTDOWN_FROM * COUNTDOWN_STEP_MS;
  if (elapsed < countdownEnd) {
    const step = Math.floor(elapsed / COUNTDOWN_STEP_MS);
    const countdown = (COUNTDOWN_FROM - step) as 3 | 2 | 1;
    return { ...state, phase: "countdown", countdown, locked: true };
  }

  // Null means that no new camera frame has been captured yet.
  // A real frame is judged once, including "none" and "uncertain".
  if (sample !== null) return finishRound({ ...state, samples: [sample] });
  if (elapsed >= countdownEnd + CAPTURE_TIMEOUT_MS) return finishRound(state);
  return { ...state, phase: "capture", countdown: null, locked: true };
}

export function resetScores(state: RoundState): RoundState {
  return { ...state, scores: { win: 0, lose: 0, tie: 0 } };
}

function finishRound(state: RoundState): RoundState {
  const decision = state.samples[0];
  if (!decision || !GESTURES.includes(decision as Gesture) || !state.cpu) {
    return {
      ...state,
      phase: "result",
      locked: false,
      countdown: null,
      outcome: "retry",
      user: null,
      revealedCpu: state.cpu,
    };
  }
  const user = decision as Gesture;
  const outcome = judge(user, state.cpu);
  return {
    ...state,
    phase: "result",
    locked: false,
    countdown: null,
    outcome,
    user,
    revealedCpu: state.cpu,
    scores: {
      win: state.scores.win + (outcome === "win" ? 1 : 0),
      lose: state.scores.lose + (outcome === "lose" ? 1 : 0),
      tie: state.scores.tie + (outcome === "tie" ? 1 : 0),
    },
  };
}

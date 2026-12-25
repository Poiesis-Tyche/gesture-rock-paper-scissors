import { describe, expect, it } from "vitest";
import type { Gesture, GestureLabel, Point3 } from "./types";
import { classifyHand } from "./gesture";
import { judge, startRound, tickRound, createRoundState, resetScores } from "./game";
import { LabelStabilizer } from "./stabilizer";

function point(x: number, y: number, z = 0): Point3 {
  return { x, y, z };
}

function add(origin: Point3, dir: Point3, scale: number): Point3 {
  return { x: origin.x + dir.x * scale, y: origin.y + dir.y * scale, z: (origin.z ?? 0) + (dir.z ?? 0) * scale };
}

function unit(from: Point3, to: Point3): Point3 {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const z = (to.z ?? 0) - (from.z ?? 0);
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}

type Pose = "rock" | "paper" | "scissors" | "point" | "three" | "thumbsup";

const FINGER_OPEN: Record<Pose, [boolean, boolean, boolean, boolean]> = {
  rock: [false, false, false, false],
  paper: [true, true, true, true],
  scissors: [true, true, false, false],
  point: [true, false, false, false],
  three: [true, true, true, false],
  thumbsup: [false, false, false, false],
};

function buildHand(pose: Pose): Point3[] {
  const hand: Point3[] = Array.from({ length: 21 }, () => point(0, 0, 0));
  const wrist = point(0.5, 0.8, 0);
  hand[0] = wrist;
  const mcps = [point(0.4, 0.62, 0), point(0.48, 0.58, 0), point(0.56, 0.6, 0), point(0.64, 0.64, 0)];
  const indexes = [5, 9, 13, 17];
  mcps.forEach((mcp, index) => {
    const mcpIndex = indexes[index] ?? 5;
    const dir = unit(wrist, mcp);
    const open = FINGER_OPEN[pose][index] ?? false;
    hand[mcpIndex] = mcp;
    hand[mcpIndex + 1] = add(mcp, dir, 0.07);
    if (open) {
      hand[mcpIndex + 2] = add(mcp, dir, 0.13);
      hand[mcpIndex + 3] = add(mcp, dir, 0.2);
    } else {
      hand[mcpIndex + 2] = add(mcp, dir, 0.03);
      hand[mcpIndex + 3] = add(mcp, dir, -0.02);
    }
  });

  const thumbOut = pose === "paper" || pose === "thumbsup";
  if (thumbOut) {
    hand[1] = point(0.44, 0.74, 0);
    hand[2] = point(0.36, 0.7, 0);
    hand[3] = point(0.28, 0.64, 0);
    hand[4] = point(0.18, 0.58, 0);
  } else {
    hand[1] = point(0.46, 0.74, 0);
    hand[2] = point(0.45, 0.68, 0);
    hand[3] = point(0.49, 0.64, 0);
    hand[4] = point(0.52, 0.61, 0);
  }
  return hand;
}

function transform(hand: Point3[], degrees: number, shift: Point3): Point3[] {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const origin = hand.reduce(
    (sum, item) => ({ x: sum.x + item.x, y: sum.y + item.y, z: (sum.z ?? 0) + (item.z ?? 0) }),
    point(0, 0, 0),
  );
  origin.x /= hand.length;
  origin.y /= hand.length;
  origin.z = (origin.z ?? 0) / hand.length;
  return hand.map((item) => {
    const x = item.x - origin.x;
    const y = item.y - origin.y;
    return {
      x: origin.x + x * cos - y * sin + shift.x,
      y: origin.y + x * sin + y * cos + shift.y,
      z: (item.z ?? 0) + (shift.z ?? 0),
    };
  });
}

describe("gesture classification", () => {
  it("recognizes the three poses, including rotated and shifted hands", () => {
    for (const pose of ["rock", "paper", "scissors"] as const) {
      const upright = classifyHand(buildHand(pose));
      const moved = classifyHand(transform(buildHand(pose), 37, point(0.05, -0.08, 0.01)));
      expect(upright.label, JSON.stringify(upright)).toBe(pose);
      expect(moved.label, JSON.stringify(moved)).toBe(pose);
    }
  });

  it("does not force unknown poses into a class", () => {
    expect(classifyHand(buildHand("point")).label).toBe("uncertain");
    expect(classifyHand(buildHand("three")).label).toBe("uncertain");
    expect(classifyHand(buildHand("thumbsup")).label).toBe("uncertain");
  });

  it("rejects a malformed landmark list", () => {
    expect(classifyHand([point(0, 0, 0)]).label).toBe("uncertain");
  });
});

describe("label stabilizer", () => {
  it("waits for a short run before showing a gesture", () => {
    const stabilizer = new LabelStabilizer();
    expect(stabilizer.push("rock")).toBe("none");
    expect(stabilizer.push("rock")).toBe("none");
    expect(stabilizer.push("rock")).toBe("rock");
  });

  it("holds a stable gesture through a single spike", () => {
    const stabilizer = new LabelStabilizer();
    for (let i = 0; i < 3; i += 1) stabilizer.push("rock");
    expect(stabilizer.push("paper")).toBe("rock");
    expect(stabilizer.push("rock")).toBe("rock");
  });

  it("switches after a new gesture dominates, and clears when the hand leaves", () => {
    const stabilizer = new LabelStabilizer();
    for (let i = 0; i < 3; i += 1) stabilizer.push("rock");
    let shown: GestureLabel = "rock";
    for (let i = 0; i < 5; i += 1) shown = stabilizer.push("paper");
    expect(shown).toBe("paper");
    for (let i = 0; i < 4; i += 1) shown = stabilizer.push("none");
    expect(shown).toBe("none");
  });

  it("reports uncertain when recent frames disagree", () => {
    const stabilizer = new LabelStabilizer();
    const labels: GestureLabel[] = ["scissors", "paper", "rock", "scissors", "paper"];
    let shown: GestureLabel = "none";
    for (const label of labels) shown = stabilizer.push(label);
    expect(shown).toBe("uncertain");
  });
});

describe("round rules", () => {
  const pairs: Array<[Gesture, Gesture, "win" | "lose" | "tie"]> = [
    ["rock", "rock", "tie"],
    ["rock", "scissors", "win"],
    ["rock", "paper", "lose"],
    ["scissors", "rock", "lose"],
    ["scissors", "scissors", "tie"],
    ["scissors", "paper", "win"],
    ["paper", "rock", "win"],
    ["paper", "scissors", "lose"],
    ["paper", "paper", "tie"],
  ];

  it.each(pairs)("%s vs %s is %s", (user, cpu, outcome) => {
    expect(judge(user, cpu)).toBe(outcome);
  });

  it("chooses the computer move before reading the user samples", () => {
    const started = startRound(createRoundState(), 0, () => 0);
    expect(started.cpu).toBe("rock");
    expect(started.revealedCpu).toBeNull();
    expect(started.samples).toEqual([]);
    const during = tickRound(started, 500, "paper");
    expect(during.cpu).toBe("rock");
    expect(during.samples).toEqual([]);
    expect(during.countdown).toBe(3);
  });

  it("ignores a second start while a round is running", () => {
    const first = startRound(createRoundState(), 0, () => 0);
    const second = startRound(first, 20, () => 0.9);
    expect(second.roundToken).toBe(first.roundToken);
    expect(second.cpu).toBe("rock");
  });

  it("scores exactly one snapshot at the end of the countdown and reveals both moves", () => {
    let state = startRound(createRoundState(), 0, () => 0);
    state = tickRound(state, 1000, null);
    expect(state.countdown).toBe(2);
    state = tickRound(state, 2000, null);
    expect(state.countdown).toBe(1);
    state = tickRound(state, 3000, null);
    expect(state.phase).toBe("capture");
    expect(state.revealedCpu).toBeNull();
    state = tickRound(state, 3001, "paper");
    expect(state.phase).toBe("result");
    expect(state.user).toBe("paper");
    expect(state.revealedCpu).toBe("rock");
    expect(state.outcome).toBe("win");
    expect(state.scores).toEqual({ win: 1, lose: 0, tie: 0 });
    expect(state.locked).toBe(false);
    expect(state.samples).toEqual(["paper"]);
    expect(tickRound(state, 3100, "rock")).toBe(state);
  });

  it("asks for a retry and does not change the score for an invalid snapshot", () => {
    let state = startRound(createRoundState(), 0, () => 0.4);
    state = tickRound(state, 3000, "uncertain");
    expect(state.outcome).toBe("retry");
    expect(state.scores).toEqual({ win: 0, lose: 0, tie: 0 });
    expect(state.samples).toEqual(["uncertain"]);
  });

  it("waits for a fresh frame and retries if the camera stops supplying frames", () => {
    let state = startRound(createRoundState(), 0, () => 0.4);
    state = tickRound(state, 3000, null);
    expect(state.phase).toBe("capture");
    state = tickRound(state, 3999, null);
    expect(state.phase).toBe("capture");
    state = tickRound(state, 4000, null);
    expect(state.outcome).toBe("retry");
    expect(state.scores).toEqual({ win: 0, lose: 0, tie: 0 });
  });

  it("resets only the score", () => {
    const state = resetScores({
      ...createRoundState(),
      scores: { win: 2, lose: 1, tie: 4 },
      phase: "result",
    });
    expect(state.scores).toEqual({ win: 0, lose: 0, tie: 0 });
    expect(state.phase).toBe("result");
  });
});

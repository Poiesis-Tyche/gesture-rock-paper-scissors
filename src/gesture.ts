import { angleAt, dist } from "./geometry";
import type { FingerName, FingerReport, FingerState, Gesture, GestureLabel, Point3 } from "./types";

export interface Classification {
  label: GestureLabel;
  fingers: FingerReport;
}

const EMPTY_FINGERS: FingerReport = {
  thumb: "ambiguous",
  index: "ambiguous",
  middle: "ambiguous",
  ring: "ambiguous",
  pinky: "ambiguous",
};

interface FingerSpec {
  name: Exclude<FingerName, "thumb">;
  mcp: number;
  pip: number;
  tip: number;
}

const FINGERS: FingerSpec[] = [
  { name: "index", mcp: 5, pip: 6, tip: 8 },
  { name: "middle", mcp: 9, pip: 10, tip: 12 },
  { name: "ring", mcp: 13, pip: 14, tip: 16 },
  { name: "pinky", mcp: 17, pip: 18, tip: 20 },
];

function fingerState(landmarks: Point3[], mcp: number, pip: number, tip: number): FingerState {
  const wrist = landmarks[0];
  const mcpPoint = landmarks[mcp];
  const pipPoint = landmarks[pip];
  const tipPoint = landmarks[tip];
  if (!wrist || !mcpPoint || !pipPoint || !tipPoint) return "ambiguous";

  const mcpDist = Math.max(dist(wrist, mcpPoint), 1e-4);
  const tipRatio = dist(wrist, tipPoint) / mcpDist;
  const pipRatio = dist(wrist, pipPoint) / mcpDist;
  const bend = angleAt(mcpPoint, pipPoint, tipPoint);

  let extended = 0;
  let curled = 0;
  if (tipRatio > 1.45 && tipRatio > pipRatio + 0.12) extended += 1;
  else if (tipRatio < pipRatio - 0.05 || tipRatio < 1.15) curled += 1;
  if (bend > 2.45) extended += 1;
  else if (bend < 1.9) curled += 1;

  if (extended >= 2 && curled === 0) return "extended";
  if (curled >= 2 && extended === 0) return "curled";
  return "ambiguous";
}

function thumbState(landmarks: Point3[]): FingerState {
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const wrist = landmarks[0];
  const mcp = landmarks[2];
  const ip = landmarks[3];
  const tip = landmarks[4];
  if (!indexMcp || !pinkyMcp || !wrist || !mcp || !ip || !tip) return "ambiguous";

  const palmWidth = Math.max(dist(indexMcp, pinkyMcp), 1e-4);
  const palmCenter = {
    x: (wrist.x + indexMcp.x + pinkyMcp.x) / 3,
    y: (wrist.y + indexMcp.y + pinkyMcp.y) / 3,
    z: ((wrist.z ?? 0) + (indexMcp.z ?? 0) + (pinkyMcp.z ?? 0)) / 3,
  };
  const tipAway = dist(tip, palmCenter);
  const ipAway = dist(ip, palmCenter);
  const spread = dist(tip, indexMcp) / palmWidth;
  const bend = angleAt(mcp, ip, tip);

  let extended = 0;
  let curled = 0;
  if (tipAway > ipAway * 1.12) extended += 1;
  else if (tipAway < ipAway * 1.04) curled += 1;
  if (spread > 0.9) extended += 1;
  else if (spread < 0.68) curled += 1;
  if (bend > 2.35) extended += 1;
  else if (bend < 1.95) curled += 1;

  if (extended >= 2 && curled === 0) return "extended";
  if (curled >= 2 && extended === 0) return "curled";
  return "ambiguous";
}

function decide(fingers: FingerReport): Gesture | "uncertain" {
  const four = [fingers.index, fingers.middle, fingers.ring, fingers.pinky];
  if (four.every((state) => state === "curled") && fingers.thumb !== "extended") return "rock";
  if (four.every((state) => state === "extended") && fingers.thumb === "extended") return "paper";
  if (
    fingers.index === "extended" &&
    fingers.middle === "extended" &&
    fingers.ring === "curled" &&
    fingers.pinky === "curled"
  ) {
    return "scissors";
  }
  return "uncertain";
}

/**
 * Classify one hand from joint distances and angles.
 * Image landmarks are used for the palm-size gate. World landmarks, when
 * present, are used for the actual geometry so a rotated hand still works.
 */
export function classifyHand(image: Point3[], world?: Point3[]): Classification {
  const geometry = world && world.length === 21 ? world : image;
  if (image.length !== 21 || geometry.length !== 21) {
    return { label: "uncertain", fingers: { ...EMPTY_FINGERS } };
  }
  const indexMcp = image[5];
  const pinkyMcp = image[17];
  if (!indexMcp || !pinkyMcp || dist(indexMcp, pinkyMcp) < 0.015) {
    return { label: "uncertain", fingers: { ...EMPTY_FINGERS } };
  }

  const fingers: FingerReport = {
    thumb: thumbState(geometry),
    index: "ambiguous",
    middle: "ambiguous",
    ring: "ambiguous",
    pinky: "ambiguous",
  };
  for (const spec of FINGERS) {
    fingers[spec.name] = fingerState(geometry, spec.mcp, spec.pip, spec.tip);
  }
  return { label: decide(fingers), fingers };
}

import { angleAt, dist } from "./geometry";
import type { GestureLabel, Point3 } from "./types";

type Vec = [number, number, number];
type Common = {
  version: number;
  feature_count: number;
  classes: string[];
  mean: number[];
  scale: number[];
};
type Svm = Common & {
  kind: "svm";
  estimators: { support: number[][]; weights: number[]; bias: number; gamma: number }[];
  calibration: { weights: number[][]; bias: number[] };
};
type Forest = Common & {
  kind: "random_forest";
  trees: { left: number[]; right: number[]; feature: number[]; threshold: number[];
    probabilities: number[][] }[];
};
type Mlp = Common & {
  kind: "mlp";
  layers: { weights: number[][]; bias: number[] }[];
};
type BaseModel = Svm | Forest | Mlp;
type Voting = {
  version: number;
  feature_count: number;
  classes: string[];
  kind: "equal_voting" | "weighted_voting";
  weights: number[];
  members: BaseModel[];
};
export type TrainedModel = BaseModel | Voting;

const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]] as const;
const TIPS = [4, 8, 12, 16, 20] as const;
const subtract = (a: Point3, b: Point3): Vec => [a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0)];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => {
  const length = Math.max(Math.hypot(...a), 1e-8);
  return [a[0] / length, a[1] / length, a[2] / length];
};
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];

/** Same feature ordering and normalization as gesture-training/scripts/features.py. */
export function gestureFeatures(p: Point3[]): number[] {
  if (p.length !== 21 || p.some(v => ![v.x, v.y, v.z ?? 0].every(Number.isFinite))) {
    throw new Error("Expected 21 finite landmarks");
  }
  const scale = Math.max(dist(p[5]!, p[17]!), 1e-8);
  const y = unit(subtract(p[9]!, p[0]!));
  const transverse = subtract(p[5]!, p[17]!);
  const projection = dot(transverse, y);
  const x = unit([
    transverse[0] - projection * y[0],
    transverse[1] - projection * y[1],
    transverse[2] - projection * y[2],
  ]);
  const z = cross(x, y);
  const features: number[] = [];
  for (const point of p) {
    const relative = subtract(point, p[0]!);
    features.push(dot(relative, x) / scale, dot(relative, y) / scale,
      Math.abs(dot(relative, z) / scale));
  }
  features.push(angleAt(p[1]!, p[2]!, p[3]!), angleAt(p[2]!, p[3]!, p[4]!));
  for (const [mcp, pip, dip, tip] of FINGERS) {
    const base = Math.max(dist(p[0]!, p[mcp]!), 1e-4);
    features.push(angleAt(p[mcp]!, p[pip]!, p[dip]!),
      angleAt(p[pip]!, p[dip]!, p[tip]!),
      dist(p[0]!, p[tip]!) / base, dist(p[0]!, p[pip]!) / base);
  }
  for (let i = 0; i < TIPS.length; i++) {
    for (let j = i + 1; j < TIPS.length; j++) {
      features.push(dist(p[TIPS[i]!]!, p[TIPS[j]!]!) / scale);
    }
  }
  return features;
}

export async function loadTrainedClassifier(url = new URL(
  import.meta.env.BASE_URL + "models/gesture_classifier.json", window.location.href,
)): Promise<TrainedModel> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Trained gesture model is not available");
  const model = await response.json() as TrainedModel;
  if (!validModel(model)) {
    throw new Error("Invalid trained gesture model");
  }
  return model;
}

function isVoting(model: TrainedModel): model is Voting {
  return model.kind === "equal_voting" || model.kind === "weighted_voting";
}

function validModel(model: TrainedModel): boolean {
  if (!model || model.version !== 2 || model.feature_count !== 91 ||
    model.classes?.length !== 4 ||
    !["other", "paper", "rock", "scissors"].every(label => model.classes.includes(label))) return false;
  if (isVoting(model)) {
    return model.members?.length === 3 && model.weights?.length === 3 &&
      model.weights.every(w => Number.isFinite(w) && w >= 0) &&
      Math.abs(model.weights.reduce((sum, w) => sum + w, 0) - 1) < 1e-6 &&
      model.members.every(member => !isVoting(member) && validModel(member));
  }
  return model.mean?.length === 91 && model.scale?.length === 91 &&
    model.scale.every(v => Number.isFinite(v) && v > 0) &&
    ["svm", "random_forest", "mlp"].includes(model.kind);
}

function softmax(values: number[]): number[] {
  const max = Math.max(...values);
  const exp = values.map(value => Math.exp(value - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map(value => value / sum);
}

function linear(input: number[], weights: number[][], bias: number[]): number[] {
  return bias.map((b, j) => input.reduce((sum, value, i) => sum + value * weights[i]![j]!, b));
}

function probabilities(model: TrainedModel, features: number[]): number[] {
  if (isVoting(model)) {
    const result = model.classes.map(() => 0);
    model.members.forEach((member, i) => {
      const weight = model.weights[i]!;
      if (weight === 0) return;
      const output = probabilities(member, features);
      model.classes.forEach((label, j) => {
        result[j] = result[j]! + weight * output[member.classes.indexOf(label)]!;
      });
    });
    return result;
  }
  // Analytically constant palm-axis coordinates can acquire rounding noise.
  // Neutralize these dimensions instead of amplifying it by a tiny scale.
  const input = features.map((value, i) => model.scale[i]! < 1e-10
    ? 0 : (value - model.mean[i]!) / model.scale[i]!);
  if (model.kind === "svm") {
    const margins = model.estimators.map(estimator => estimator.support.reduce((sum, support, i) => {
      const distance = support.reduce((total, value, j) => total + (value - input[j]!) ** 2, 0);
      return sum + estimator.weights[i]! * Math.exp(-estimator.gamma * distance);
    }, estimator.bias));
    return softmax(linear(margins, model.calibration.weights, model.calibration.bias));
  }
  if (model.kind === "random_forest") {
    const result = model.classes.map(() => 0);
    for (const tree of model.trees) {
      let node = 0;
      while (tree.left[node] !== -1) {
        node = Math.fround(input[tree.feature[node]!]!) <= tree.threshold[node]! ? tree.left[node]! : tree.right[node]!;
      }
      tree.probabilities[node]!.forEach((p, i) => { result[i] = result[i]! + p; });
    }
    return result.map(value => value / model.trees.length);
  }
  let activation = input;
  for (const [index, layer] of model.layers.entries()) {
    const final = index === model.layers.length - 1;
    activation = linear(activation, layer.weights, layer.bias);
    if (!final) activation = activation.map(value => Math.max(0, value));
  }
  return softmax(activation);
}

export function predictTrainedGesture(model: TrainedModel, world: Point3[]): GestureLabel {
  const features = gestureFeatures(world);
  const output = probabilities(model, features);
  let best = 0;
  for (let i = 1; i < output.length; i++) {
    if (output[i]! > output[best]!) best = i;
  }
  const label = model.classes[best];
  return label === "rock" || label === "paper" || label === "scissors" ? label : "uncertain";
}

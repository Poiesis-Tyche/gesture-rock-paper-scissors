export interface Point3 {
  x: number;
  y: number;
  z?: number;
}

export type Gesture = "rock" | "scissors" | "paper";
export type GestureLabel = Gesture | "none" | "uncertain";
export type FingerName = "thumb" | "index" | "middle" | "ring" | "pinky";
export type FingerState = "extended" | "curled" | "ambiguous";
export type FingerReport = Record<FingerName, FingerState>;

export const FINGER_NAMES: FingerName[] = ["thumb", "index", "middle", "ring", "pinky"];

export const LABEL_TEXT: Record<GestureLabel, string> = {
  rock: "石头",
  scissors: "剪刀",
  paper: "布",
  none: "未检测到手",
  uncertain: "手势不确定",
};

export const FINGER_NAME_TEXT: Record<FingerName, string> = {
  thumb: "拇指",
  index: "食指",
  middle: "中指",
  ring: "无名指",
  pinky: "小指",
};

export const FINGER_STATE_TEXT: Record<FingerState, string> = {
  extended: "伸直",
  curled: "弯曲",
  ambiguous: "不确定",
};

export const OUTCOME_TEXT = {
  win: "你赢了",
  lose: "你输了",
  tie: "平局",
  retry: "未识别到有效手势，请重试",
} as const;

export type Outcome = keyof typeof OUTCOME_TEXT;

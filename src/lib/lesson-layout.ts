/**
 * レッスン画面の左右の幅と、ノート欄の開閉状態
 *
 * 生徒ごとに見やすい幅が違うため、ブラウザの Cookie に覚えておく。
 * localStorage ではなく Cookie にするのは、サーバーで読んで最初の表示から反映し、
 * 開くたびにレイアウトがずれないようにするため。DB には保存しない。
 */

export const LESSON_LAYOUT_COOKIE = "lesson-layout";

/** 既定のノート欄の幅（%）。以前の固定レイアウト（左 1.15 : 右 1）に合わせる */
export const DEFAULT_NOTE_PERCENT = 46.5;

/** 保存できるノート欄の幅（%）の範囲。極端な値で画面が崩れないよう丸める */
export const MIN_NOTE_PERCENT = 20;
export const MAX_NOTE_PERCENT = 70;

export type LessonLayout = {
  /** ノート欄を開いたときの幅（%） */
  notePercent: number;
  /** ノート欄を閉じているか */
  noteCollapsed: boolean;
};

export const DEFAULT_LESSON_LAYOUT: LessonLayout = {
  notePercent: DEFAULT_NOTE_PERCENT,
  noteCollapsed: false,
};

/** ノート欄の幅を保存できる範囲に丸める（小数第1位まで） */
export function clampNotePercent(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_NOTE_PERCENT;
  const clamped = Math.min(MAX_NOTE_PERCENT, Math.max(MIN_NOTE_PERCENT, value));
  return Math.round(clamped * 10) / 10;
}

/** Cookie の値（例: "46.5:0"）を読む。読めなければ既定値 */
export function parseLessonLayout(value: string | undefined | null): LessonLayout {
  if (!value) return DEFAULT_LESSON_LAYOUT;
  const match = /^(\d+(?:\.\d+)?):([01])$/.exec(value.trim());
  if (!match) return DEFAULT_LESSON_LAYOUT;
  return {
    notePercent: clampNotePercent(Number(match[1])),
    noteCollapsed: match[2] === "1",
  };
}

/** Cookie に書く値にする（例: "46.5:0"） */
export function serializeLessonLayout(layout: LessonLayout): string {
  return `${clampNotePercent(layout.notePercent)}:${layout.noteCollapsed ? "1" : "0"}`;
}

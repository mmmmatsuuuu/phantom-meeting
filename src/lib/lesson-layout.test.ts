import { describe, expect, it } from "vitest";
import {
  DEFAULT_LESSON_LAYOUT,
  DEFAULT_NOTE_PERCENT,
  MAX_NOTE_PERCENT,
  MIN_NOTE_PERCENT,
  clampNotePercent,
  parseLessonLayout,
  serializeLessonLayout,
} from "./lesson-layout";

describe("clampNotePercent", () => {
  it("範囲内の値は小数第1位に丸める", () => {
    expect(clampNotePercent(42.345)).toBe(42.3);
  });

  it("範囲外の値は端にそろえる", () => {
    expect(clampNotePercent(5)).toBe(MIN_NOTE_PERCENT);
    expect(clampNotePercent(95)).toBe(MAX_NOTE_PERCENT);
  });

  it("数でなければ既定値", () => {
    expect(clampNotePercent(Number.NaN)).toBe(DEFAULT_NOTE_PERCENT);
  });
});

describe("parseLessonLayout", () => {
  it("幅と開閉状態を読む", () => {
    expect(parseLessonLayout("40:1")).toEqual({ notePercent: 40, noteCollapsed: true });
    expect(parseLessonLayout("55.5:0")).toEqual({ notePercent: 55.5, noteCollapsed: false });
  });

  it("保存されていなければ既定値", () => {
    expect(parseLessonLayout(undefined)).toEqual(DEFAULT_LESSON_LAYOUT);
    expect(parseLessonLayout("")).toEqual(DEFAULT_LESSON_LAYOUT);
  });

  it("形式が違えば既定値", () => {
    expect(parseLessonLayout("abc")).toEqual(DEFAULT_LESSON_LAYOUT);
    expect(parseLessonLayout("40:2")).toEqual(DEFAULT_LESSON_LAYOUT);
    expect(parseLessonLayout("-10:0")).toEqual(DEFAULT_LESSON_LAYOUT);
  });

  it("範囲外の幅は丸める", () => {
    expect(parseLessonLayout("99:0").notePercent).toBe(MAX_NOTE_PERCENT);
  });
});

describe("serializeLessonLayout", () => {
  it("読み書きで元に戻る", () => {
    const layout = { notePercent: 38.2, noteCollapsed: true };
    expect(parseLessonLayout(serializeLessonLayout(layout))).toEqual(layout);
  });

  it("書くときも幅を丸める", () => {
    expect(serializeLessonLayout({ notePercent: 12, noteCollapsed: false })).toBe(
      `${MIN_NOTE_PERCENT}:0`
    );
  });
});

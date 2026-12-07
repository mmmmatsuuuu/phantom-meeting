import { describe, expect, it } from "vitest";
import { isOrderingCorrect, toOptionTexts } from "./quiz-ordering";

describe("toOptionTexts", () => {
  it("数値の選択肢を文字列にそろえる", () => {
    expect(toOptionTexts([10, 2, 5])).toEqual(["10", "2", "5"]);
  });

  it("文字列の選択肢はそのまま", () => {
    expect(toOptionTexts(["a", "b"])).toEqual(["a", "b"]);
  });

  it("null・undefined は空文字にする", () => {
    expect(toOptionTexts([null, undefined, 0])).toEqual(["", "", "0"]);
  });

  it("配列でなければ空配列", () => {
    expect(toOptionTexts(null)).toEqual([]);
    expect(toOptionTexts("2,5,10")).toEqual([]);
  });
});

describe("isOrderingCorrect", () => {
  it("順番が同じなら正解", () => {
    expect(isOrderingCorrect(["2", "5", "10"], ["2", "5", "10"])).toBe(true);
  });

  it("正解が数値で保存されていても、文字列の回答と照合できる", () => {
    expect(isOrderingCorrect(["2", "5", "10"], [2, 5, 10])).toBe(true);
  });

  it("順番が違えば不正解", () => {
    expect(isOrderingCorrect(["10", "2", "5"], [2, 5, 10])).toBe(false);
  });

  it("長さが違えば不正解", () => {
    expect(isOrderingCorrect(["2", "5"], [2, 5, 10])).toBe(false);
  });

  it("正解が配列でなければ不正解", () => {
    expect(isOrderingCorrect(["2"], null)).toBe(false);
  });
});

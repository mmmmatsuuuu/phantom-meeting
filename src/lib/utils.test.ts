import { describe, expect, it } from "vitest";
import { truncate } from "./utils";

describe("truncate", () => {
  it("上限ちょうどまではそのまま返す", () => {
    expect(truncate("あ".repeat(100), 100)).toBe("あ".repeat(100));
  });

  it("上限を超えたら切って「…」を付ける", () => {
    expect(truncate("あ".repeat(101), 100)).toBe(`${"あ".repeat(100)}…`);
  });

  it("前後の空白は数えない", () => {
    expect(truncate("  あいう\n", 3)).toBe("あいう");
  });

  it("絵文字を途中で切らない", () => {
    expect(truncate("🎷🎷🎷", 2)).toBe("🎷🎷…");
  });
});

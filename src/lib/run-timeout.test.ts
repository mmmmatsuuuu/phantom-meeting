import { describe, expect, it } from "vitest";
import { DEFAULT_RUN_TIMEOUT_MS, timeoutMessage } from "./run-timeout";

describe("timeoutMessage", () => {
  it("秒に直して表示する", () => {
    expect(timeoutMessage(DEFAULT_RUN_TIMEOUT_MS)).toBe(
      "10秒以上動き続けたため止めました（無限ループの可能性があります）"
    );
  });

  it("半端なミリ秒は四捨五入する", () => {
    expect(timeoutMessage(2_600)).toContain("3秒以上");
  });
});

/** コード実行の時間制限の既定値。Python と JavaScript で揃えて体感を統一する */
export const DEFAULT_RUN_TIMEOUT_MS = 10_000;

/** 時間切れで止めたときに表示する文言 */
export function timeoutMessage(timeoutMs: number): string {
  return `${Math.round(timeoutMs / 1000)}秒以上動き続けたため止めました（無限ループの可能性があります）`;
}

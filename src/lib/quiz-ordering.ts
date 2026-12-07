/**
 * 並び替え問題の選択肢・正解の扱い
 *
 * 選択肢は文字列で扱う前提だが、JSON 取り込みで `[10, 2, 5]` のような数値のまま
 * 保存された問題がある。数値のままだと、ドラッグした短冊の id（文字列に変換して照合）と
 * 一致せず、並び替えが効かない。読み出し時にここで文字列にそろえる。
 */

/** 選択肢・正解の配列を文字列の配列にそろえる（配列でなければ空配列） */
export function toOptionTexts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => (v === null || v === undefined ? "" : String(v)));
}

/** 回答の順番が正解と一致するか（数値・文字列の違いは無視する） */
export function isOrderingCorrect(items: unknown, correct: unknown): boolean {
  const a = toOptionTexts(items);
  const b = toOptionTexts(correct);
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

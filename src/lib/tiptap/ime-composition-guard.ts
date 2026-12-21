import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/**
 * IME の変換中に、何も変えないトランザクションを捨てるか。
 *
 * ChromeOS では変換中の Backspace が通常のキー入力として届き、ブラウザが変換中の文字を 1 文字消す。
 * ProseMirror はこの削除を「Backspace が押された」とみなして tiptap のキー操作（Backspace）を呼ぶが、
 * tiptap のコマンドは何もしなかったときも空のトランザクションを送る。変換中の印（composition）が
 * 付かないため、ProseMirror が画面を消す前の内容で描き直し、ブラウザの変換が途切れる
 * （下線が消えて変換できなくなる）。何も変えないトランザクションなので、捨てても失うものはない
 */
export function shouldDropDuringComposition(tr: Transaction, composing: boolean): boolean {
  return (
    composing &&
    tr.isGeneric && // メタ情報なし（ProseMirror 自身の変換中のトランザクションには composition が付く）
    !tr.docChanged &&
    !tr.selectionSet &&
    !tr.storedMarksSet
  );
}

/** IME の変換が途切れないようにする（shouldDropDuringComposition を参照） */
export const ImeCompositionGuard = Extension.create({
  name: "imeCompositionGuard",

  addProseMirrorPlugins() {
    let view: EditorView | null = null;
    return [
      new Plugin({
        key: new PluginKey("imeCompositionGuard"),
        view(editorView) {
          view = editorView;
          return {
            destroy() {
              view = null;
            },
          };
        },
        filterTransaction: (tr) => !shouldDropDuringComposition(tr, view?.composing ?? false),
      }),
    ];
  },
});

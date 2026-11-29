import { TextStyle } from "@tiptap/extension-text-style";

/**
 * ノートで使える文字色。DB には色コードではなく CSS 変数を保存し、
 * あとで色味を調整したときに書き済みのノートにも反映されるようにする（値は globals.css の --note-*）
 */
export const NOTE_TEXT_COLORS = [
  { label: "赤", value: "var(--note-red)" },
  { label: "青", value: "var(--note-blue)" },
  { label: "緑", value: "var(--note-green)" },
] as const;

/**
 * 文字色を載せる TextStyle。Markdown に書き出すときは色を捨てて文字だけを残す
 * （tiptap-markdown は既定で未知の装飾を <span style=...> の HTML として出力してしまうため）
 */
export const NoteTextStyle = TextStyle.extend({
  addStorage() {
    return {
      markdown: {
        serialize: { open: "", close: "" },
      },
    };
  },
});

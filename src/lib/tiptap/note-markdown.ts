import { Editor, type JSONContent } from "@tiptap/core";
import { Markdown } from "tiptap-markdown";
import { createNoteExtensions } from "@/lib/tiptap/note-extensions";

/**
 * ノートの内容を Markdown に変換する。
 * ノートと同じ拡張一式で読み込む。tiptap は知らない要素（表・画像・文字色など）を含む内容を
 * 読み込むと全体を空にしてしまうため、拡張を減らしてはいけない。
 * 画面に載せる必要はないので element: null で DOM を作らずに動かす（画像のサイズ変更用の表示部品も作られない）
 */
export function noteContentToMarkdown(content: JSONContent): string {
  const editor = new Editor({
    element: null,
    extensions: [...createNoteExtensions(), Markdown],
    content,
  });
  try {
    const storage = editor.storage as unknown as { markdown: { getMarkdown: () => string } };
    return storage.markdown.getMarkdown();
  } finally {
    editor.destroy();
  }
}

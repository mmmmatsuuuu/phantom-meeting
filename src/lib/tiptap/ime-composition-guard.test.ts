import { describe, expect, it } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { shouldDropDuringComposition } from "@/lib/tiptap/ime-composition-guard";

const schema = new Schema({
  nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} },
  marks: { strong: {} },
});
const state = EditorState.create({ schema, doc: schema.node("doc", null, [schema.node("paragraph", null, [schema.text("あいう")])]) });

describe("shouldDropDuringComposition", () => {
  it("変換中の、何も変えないトランザクションは捨てる", () => {
    expect(shouldDropDuringComposition(state.tr, true)).toBe(true);
  });

  it("変換中でなければ捨てない", () => {
    expect(shouldDropDuringComposition(state.tr, false)).toBe(false);
  });

  it("文書を変えるトランザクションは捨てない", () => {
    expect(shouldDropDuringComposition(state.tr.delete(3, 4), true)).toBe(false);
  });

  it("選択を変えるトランザクションは捨てない", () => {
    expect(shouldDropDuringComposition(state.tr.setSelection(TextSelection.create(state.doc, 2)), true)).toBe(false);
  });

  it("入力中の装飾を変えるトランザクションは捨てない", () => {
    expect(shouldDropDuringComposition(state.tr.setStoredMarks([schema.marks.strong.create()]), true)).toBe(false);
  });

  it("メタ情報の付いたトランザクション（ProseMirror の変換中の更新など）は捨てない", () => {
    expect(shouldDropDuringComposition(state.tr.setMeta("composition", 1), true)).toBe(false);
  });
});

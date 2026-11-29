import { describe, expect, it } from "vitest";
import { noteContentToMarkdown } from "@/lib/tiptap/note-markdown";

const paragraph = (content: Record<string, unknown>[]) => ({ type: "paragraph", content });

describe("noteContentToMarkdown", () => {
  it("文字色は捨てて文字だけを残す", () => {
    const md = noteContentToMarkdown({
      type: "doc",
      content: [
        paragraph([
          { type: "text", text: "ここは" },
          {
            type: "text",
            text: "大事",
            marks: [{ type: "textStyle", attrs: { color: "var(--note-red)" } }],
          },
          { type: "text", text: "です" },
        ]),
      ],
    });
    expect(md).toBe("ここは大事です");
  });

  it("色と太字が重なっていても太字は残す", () => {
    const md = noteContentToMarkdown({
      type: "doc",
      content: [
        paragraph([
          {
            type: "text",
            text: "注意",
            marks: [{ type: "bold" }, { type: "textStyle", attrs: { color: "var(--note-blue)" } }],
          },
        ]),
      ],
    });
    expect(md).toBe("**注意**");
  });

  it("表を含むノートも空にならない", () => {
    const cell = (type: string, text: string) => ({
      type,
      content: [paragraph([{ type: "text", text }])],
    });
    const md = noteContentToMarkdown({
      type: "doc",
      content: [
        paragraph([{ type: "text", text: "前の文" }]),
        {
          type: "table",
          content: [
            { type: "tableRow", content: [cell("tableHeader", "項目"), cell("tableHeader", "値")] },
            { type: "tableRow", content: [cell("tableCell", "x"), cell("tableCell", "1")] },
          ],
        },
      ],
    });
    expect(md).toContain("前の文");
    expect(md).toContain("| 項目 | 値 |");
    expect(md).toContain("| x | 1 |");
  });

  it("画像を含むノートも空にならない", () => {
    const md = noteContentToMarkdown({
      type: "doc",
      content: [
        paragraph([{ type: "text", text: "図" }]),
        { type: "image", attrs: { src: "https://example.com/a.png", alt: "図1", width: 300 } },
      ],
    });
    expect(md).toContain("図");
    expect(md).toContain("https://example.com/a.png");
  });
});

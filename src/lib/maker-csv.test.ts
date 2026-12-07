import { describe, expect, it } from "vitest";
import { buildMakerClassCsv, escapeCsvCell } from "./maker-csv";

const profile = (id: string, student_number: number | null) => ({
  id,
  display_name: `生徒${id}`,
  student_number,
  role: "student",
});
const content = (user_id: string, title: string) => ({
  user_id,
  title,
  description: `${title}の説明`,
  code: `print("${title}")`,
});
const T1 = "2026-11-01T01:05:00+00:00";

/** BOM と末尾の改行を除いて行に分ける */
const linesOf = (csv: string) => csv.slice(1).trimEnd().split("\r\n");

describe("escapeCsvCell", () => {
  it("カンマ・引用符・改行を含む値を引用符で囲む", () => {
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("1行目\n2行目")).toBe('"1行目\n2行目"');
  });

  it("特殊な文字を含まない値はそのまま返す", () => {
    expect(escapeCsvCell("作品")).toBe("作品");
    expect(escapeCsvCell("")).toBe("");
  });

  it("数式として解釈される先頭の文字に ' を付ける", () => {
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");
    expect(escapeCsvCell("+81")).toBe("'+81");
    expect(escapeCsvCell("-x")).toBe("'-x");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });
});

describe("buildMakerClassCsv", () => {
  it("BOM で始まり、見出しの行を出す", () => {
    const csv = buildMakerClassCsv([], [], []);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(linesOf(csv)).toEqual(["学籍番号,氏名,状態,作品名,説明,コード,提出日時"]);
  });

  it("全員を学籍番号順に出し、状態ごとに出す内容を変える", () => {
    const csv = buildMakerClassCsv(
      [profile("d", 1104), profile("a", 1101), profile("b", 1102), profile("c", 1103)],
      [
        { ...content("a", "下書きA"), updated_at: T1 },
        { ...content("c", "下書きC"), updated_at: T1 },
      ],
      [
        { ...content("a", "作品A"), submitted_at: T1, hidden_at: null },
        { ...content("b", "作品B"), submitted_at: T1, hidden_at: T1 },
      ]
    );
    expect(linesOf(csv).slice(1)).toEqual([
      // 提出後に下書きを更新していても、提出物を出す
      '1101,生徒a,提出済み,作品A,作品Aの説明,"print(""作品A"")",2026/11/01 10:05',
      '1102,生徒b,公開停止中,作品B,作品Bの説明,"print(""作品B"")",2026/11/01 10:05',
      '1103,生徒c,下書き中,下書きC,下書きCの説明,"print(""下書きC"")",',
      "1104,生徒d,未着手,,,,",
    ]);
  });

  it("複数行のコードを 1 つのセルに収める", () => {
    const csv = buildMakerClassCsv(
      [profile("a", 1101)],
      [],
      [
        {
          user_id: "a",
          title: "t",
          description: "d",
          code: 'x = input()\nprint("x")',
          submitted_at: T1,
          hidden_at: null,
        },
      ]
    );
    expect(csv).toContain('"x = input()\nprint(""x"")"');
  });
});

import { buildMakerRoster, type MakerRosterStatus } from "@/lib/maker-roster";

/** CSV に出す状態の表記（提出状況の画面と揃える） */
const STATUS_LABELS: Record<MakerRosterStatus, string> = {
  submitted: "提出済み",
  hidden: "公開停止中",
  draft: "下書き中",
  not_started: "未着手",
};

const HEADER = ["学籍番号", "氏名", "状態", "作品名", "説明", "コード", "提出日時"];

/** Excel が UTF-8 と判定できるよう先頭に付ける BOM */
const BOM = "﻿";

const submittedAtFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

type CsvProfile = {
  id: string;
  display_name: string;
  student_number: number | null;
  role: string;
};
type CsvContent = { user_id: string; title: string; description: string; code: string };
type CsvWork = CsvContent & { updated_at: string };
type CsvSubmission = CsvContent & { submitted_at: string; hidden_at: string | null };

/**
 * 1 つのセルの値をエスケープする。
 * 生徒が書いた文字列が = + - @ やタブ・CR で始まると、表計算ソフトが数式として実行するため、
 * 先頭に ' を付けて文字列として扱わせる（CSV インジェクション対策）
 */
export function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * クラスの生徒全員の作品を CSV にする（1 行 1 人、学籍番号順）。
 * 提出済み・公開停止中は提出物を、下書き中は下書きを出す。未着手は作品の列を空にする。
 * 課題設定（教師だけが見るメモ）は含めない
 */
export function buildMakerClassCsv(
  profiles: CsvProfile[],
  works: CsvWork[],
  submissions: CsvSubmission[]
): string {
  const workByUser = new Map(works.map((w) => [w.user_id, w]));
  const submissionByUser = new Map(submissions.map((s) => [s.user_id, s]));
  const roster = buildMakerRoster(profiles, works, submissions);

  const rows = roster.map((entry) => {
    const submission = submissionByUser.get(entry.userId);
    const content = submission ?? workByUser.get(entry.userId);
    return [
      entry.studentNumber?.toString() ?? "",
      entry.displayName,
      STATUS_LABELS[entry.status],
      content?.title ?? "",
      content?.description ?? "",
      content?.code ?? "",
      submission ? submittedAtFormat.format(new Date(submission.submitted_at)) : "",
    ];
  });

  // 改行は Excel が標準とする CRLF にする（セル内の改行はそのまま残す）
  return BOM + [HEADER, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

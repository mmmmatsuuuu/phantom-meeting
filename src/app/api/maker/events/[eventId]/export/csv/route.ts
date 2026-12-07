import { NextRequest, NextResponse } from "next/server";
import { requireTeacher } from "@/lib/api/auth";
import { parseGradeClassParams } from "@/lib/api/params";
import { getMakerClassExport, getMakerEvent } from "@/lib/db/maker";
import { buildMakerClassCsv } from "@/lib/maker-csv";
import { studentNumberRange } from "@/lib/student-number";

type Params = { params: Promise<{ eventId: string }> };

/** 自由制作の作品を 1 クラス分 CSV で書き出す（評価用） */
export async function GET(req: NextRequest, { params }: Params) {
  const { eventId } = await params;
  const { errorResponse } = await requireTeacher();
  if (errorResponse) return errorResponse;

  const parsed = parseGradeClassParams(req.nextUrl.searchParams);
  if (parsed.errorResponse) return parsed.errorResponse;
  const { grade, classNum } = parsed.params;

  const event = await getMakerEvent(eventId);
  if (!event) {
    return NextResponse.json({ data: null, error: "Not found" }, { status: 404 });
  }

  const exported = await getMakerClassExport(eventId, studentNumberRange(grade, classNum));
  if (!exported) {
    return NextResponse.json({ data: null, error: "取得に失敗しました" }, { status: 500 });
  }

  const csv = buildMakerClassCsv(exported.profiles, exported.works, exported.submissions);
  const safeTitle = event.title.replace(/[\\/:*?"<>|]/g, "_");
  const filename = `自由制作_${safeTitle}_${grade}年${classNum}組.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      // filename は日本語を扱えないブラウザ向けの代替、filename* が本来の名前
      "Content-Disposition": `attachment; filename="maker-${grade}-${classNum}.csv"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

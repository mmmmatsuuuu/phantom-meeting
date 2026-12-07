"use client";

import { useRef } from "react";
import { GripVerticalIcon } from "lucide-react";
import type { Layout, LayoutChangedMeta } from "react-resizable-panels";
import type { QuizWithQuestions } from "@/lib/db/quizzes";
import type { CodeSnippet, StudentCodeStateEntry } from "@/lib/db/code-snippets";
import type { TiptapDoc } from "@/lib/tiptap-utils";
import {
  DEFAULT_LESSON_LAYOUT,
  LESSON_LAYOUT_COOKIE,
  serializeLessonLayout,
  type LessonLayout,
} from "@/lib/lesson-layout";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import LessonTabs from "@/components/lesson/lesson-tabs";
import LessonSidePanel from "@/components/lesson/lesson-side-panel";

const MAIN_PANEL_ID = "main";
const NOTE_PANEL_ID = "note";

// 動画の追従（sticky）とノートのツールバーの追従が効くよう、パネルではみ出しを切らない
const VISIBLE_OVERFLOW = { overflow: "visible" } as const;

type Props = {
  lessonId: string;
  youtubeUrl: string;
  quiz: QuizWithQuestions | null;
  template: TiptapDoc | null;
  /** このレッスン以外で要復習のレッスン数（提出後ナッジ用） */
  otherReviewCount?: number;
  enablePlayground?: boolean;
  codeSnippets?: CodeSnippet[];
  initialCodeStates?: Record<string, StudentCodeStateEntry>;
  /** Cookie に保存された左右の幅 */
  initialLayout?: LessonLayout;
};

/** 幅の設定をブラウザの Cookie に覚えておく（1年間） */
function saveLayoutCookie(layout: LessonLayout) {
  document.cookie = `${LESSON_LAYOUT_COOKIE}=${serializeLessonLayout(layout)}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * 左に動画と小テスト、右にノート（とコード）を並べる。PC での利用が前提（docs/design.md）
 * 境目のつまみをドラッグすると左右の幅を変えられる
 */
export default function LessonContent({
  lessonId,
  youtubeUrl,
  quiz,
  template,
  otherReviewCount = 0,
  enablePlayground = false,
  codeSnippets = [],
  initialCodeStates = {},
  initialLayout = DEFAULT_LESSON_LAYOUT,
}: Props) {
  const layoutRef = useRef<LessonLayout>(initialLayout);

  const handleLayoutChanged = (layout: Layout, meta: LayoutChangedMeta) => {
    // 画面サイズの変化などで変わった幅は覚えない。生徒が動かした幅だけ覚える
    if (!meta.isUserInteraction) return;
    const notePercent = (meta.requestedLayout ?? layout)[NOTE_PANEL_ID];
    if (notePercent === undefined) return;
    layoutRef.current = { ...layoutRef.current, notePercent };
    saveLayoutCookie(layoutRef.current);
  };

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      defaultLayout={{
        [MAIN_PANEL_ID]: 100 - initialLayout.notePercent,
        [NOTE_PANEL_ID]: initialLayout.notePercent,
      }}
      onLayoutChanged={handleLayoutChanged}
      style={VISIBLE_OVERFLOW}
    >
      <ResizablePanel id={MAIN_PANEL_ID} minSize={400} style={VISIBLE_OVERFLOW}>
        <LessonTabs youtubeUrl={youtubeUrl} quiz={quiz} otherReviewCount={otherReviewCount} />
      </ResizablePanel>

      <ResizableHandle
        aria-label="動画とノートの幅を変える"
        className="group/handle w-8 bg-transparent focus-visible:ring-0"
      >
        <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-rule transition-colors group-data-[separator=hover]/handle:bg-ink group-data-[separator=active]/handle:bg-ink group-focus-visible/handle:bg-ink" />
        {/* 縦に長いページでも見えるよう、つまみは画面の中ほどに止める */}
        <span className="sticky top-[45vh] z-10 flex h-9 w-3.5 items-center justify-center self-start rounded-sm border border-rule-strong bg-paper text-muted-foreground transition-colors group-data-[separator=hover]/handle:text-ink group-data-[separator=active]/handle:text-ink">
          <GripVerticalIcon className="size-3" />
        </span>
      </ResizableHandle>

      <ResizablePanel id={NOTE_PANEL_ID} minSize={320} style={VISIBLE_OVERFLOW}>
        <LessonSidePanel
          lessonId={lessonId}
          template={template}
          enablePlayground={enablePlayground}
          snippets={codeSnippets}
          initialCodeStates={initialCodeStates}
        />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

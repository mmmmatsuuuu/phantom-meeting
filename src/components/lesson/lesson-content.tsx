"use client";

import { useRef, useState } from "react";
import { GripVerticalIcon, PanelRightOpenIcon } from "lucide-react";
import { usePanelRef, type Layout, type LayoutChangedMeta } from "react-resizable-panels";
import type { QuizWithQuestions } from "@/lib/db/quizzes";
import type { CodeSnippet, StudentCodeStateEntry } from "@/lib/db/code-snippets";
import type { TiptapDoc } from "@/lib/tiptap-utils";
import {
  DEFAULT_LESSON_LAYOUT,
  LESSON_LAYOUT_COOKIE,
  serializeLessonLayout,
  type LessonLayout,
} from "@/lib/lesson-layout";
import { cn } from "@/lib/utils";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import LessonTabs from "@/components/lesson/lesson-tabs";
import LessonSidePanel from "@/components/lesson/lesson-side-panel";

const MAIN_PANEL_ID = "main";
const NOTE_PANEL_ID = "note";

/** ノート欄を閉じたときに残す帯の幅（px） */
const COLLAPSED_NOTE_PX = 40;
/**
 * 閉じた状態で開くときの、サーバー描画用の仮の幅（%）。
 * 画面幅がわからないので帯の幅を % で近似し、描画後にライブラリが帯の幅（px）に直す
 */
const COLLAPSED_NOTE_PERCENT_HINT = 3;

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

/** 幅と開閉の設定をブラウザの Cookie に覚えておく（1年間） */
function saveLayoutCookie(layout: LessonLayout) {
  document.cookie = `${LESSON_LAYOUT_COOKIE}=${serializeLessonLayout(layout)}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * 左に動画と小テスト、右にノート（とコード）を並べる。PC での利用が前提（docs/design.md）
 * 境目のつまみをドラッグすると左右の幅を変えられる。
 * 小テストをノートを見ずに解きたい生徒もいるため、ノート・コード欄は閉じられる。
 * 閉じても中身は外さずに隠すだけにして、書きかけのノートや未保存のコードを消さない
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
  const [noteCollapsed, setNoteCollapsed] = useState(initialLayout.noteCollapsed);
  const notePanelRef = usePanelRef();

  const handleLayoutChanged = (layout: Layout, meta: LayoutChangedMeta) => {
    const collapsed = notePanelRef.current?.isCollapsed() ?? false;
    const prev = layoutRef.current;
    // 開いた幅は生徒が動かしたときだけ覚える（画面サイズの変化や閉じたときの幅は覚えない）
    const requested = (meta.requestedLayout ?? layout)[NOTE_PANEL_ID];
    const notePercent =
      !collapsed && meta.isUserInteraction && requested !== undefined ? requested : prev.notePercent;
    if (notePercent === prev.notePercent && collapsed === prev.noteCollapsed) return;
    layoutRef.current = { notePercent, noteCollapsed: collapsed };
    saveLayoutCookie(layoutRef.current);
  };

  // つまみを端までドラッグして閉じたときも、帯の表示に切り替える
  const handleNoteResize = () => {
    setNoteCollapsed(notePanelRef.current?.isCollapsed() ?? false);
  };

  const closeNote = () => notePanelRef.current?.collapse();

  const openNote = () => {
    const panel = notePanelRef.current;
    if (!panel) return;
    panel.expand();
    // 前に開いていた幅に戻す
    panel.resize(`${layoutRef.current.notePercent}%`);
  };

  const initialNotePercent = initialLayout.noteCollapsed
    ? COLLAPSED_NOTE_PERCENT_HINT
    : initialLayout.notePercent;

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      defaultLayout={{
        [MAIN_PANEL_ID]: 100 - initialNotePercent,
        [NOTE_PANEL_ID]: initialNotePercent,
      }}
      onLayoutChanged={handleLayoutChanged}
      style={VISIBLE_OVERFLOW}
    >
      <ResizablePanel id={MAIN_PANEL_ID} minSize={400} style={VISIBLE_OVERFLOW}>
        {/* ノートを閉じて広がったときも、動画が大きくなりすぎないよう幅に上限を付けて中央に寄せる。
            h-full は、動画の追従（sticky）が効く範囲をパネルの高さいっぱいにするため */}
        <div className={cn("h-full", noteCollapsed && "mx-auto w-full max-w-[900px]")}>
          <LessonTabs youtubeUrl={youtubeUrl} quiz={quiz} otherReviewCount={otherReviewCount} />
        </div>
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

      <ResizablePanel
        id={NOTE_PANEL_ID}
        panelRef={notePanelRef}
        minSize={320}
        collapsible
        collapsedSize={COLLAPSED_NOTE_PX}
        onResize={handleNoteResize}
        style={VISIBLE_OVERFLOW}
      >
        {noteCollapsed && (
          <button
            type="button"
            onClick={openNote}
            aria-label="ノートとコードを開く"
            className="sticky top-20 flex w-full flex-col items-center gap-2 rounded-sm border border-rule-strong bg-surface py-3 text-[13px] text-muted-foreground transition-colors hover:bg-sheet hover:text-ink"
          >
            <PanelRightOpenIcon className="size-4" aria-hidden />
            <span className="[writing-mode:vertical-rl] tracking-widest">
              {enablePlayground ? "ノート・コード" : "ノート"}
            </span>
          </button>
        )}
        <div className={noteCollapsed ? "hidden" : ""}>
          <LessonSidePanel
            lessonId={lessonId}
            template={template}
            enablePlayground={enablePlayground}
            snippets={codeSnippets}
            initialCodeStates={initialCodeStates}
            onClose={closeNote}
          />
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

"use client";

import { useState, useRef, useEffect } from "react";
import type { CodeSnippet, StudentCodeStateEntry } from "@/lib/db/code-snippets";
import CodeEditor from "@/components/lesson/code-editor";
import SubmitButton from "@/components/shared/submit-button";
import type { PythonSandbox } from "@/lib/python-sandbox";
import { DEFAULT_RUN_TIMEOUT_MS } from "@/lib/run-timeout";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const LANGUAGE_LABELS: Record<CodeSnippet["language"], string> = {
  python: "Python",
  javascript: "JavaScript",
};

// 無限ループ等で大量出力された場合に文字列肥大化・描画負荷を防ぐための上限
const MAX_OUTPUT_CHARS = 8000;

// Pythonの例外はTraceback（内部の変換処理由来のフレームを含む）付きで返ってくるため、
// 生徒に伝わりやすいよう最後の行（例外の型とメッセージ）だけを抜き出す
function formatRunError(message: string): string {
  const lines = message.trim().split("\n").filter((line) => line.trim() !== "");
  return lines.length > 0 ? lines[lines.length - 1] : message;
}

type Props = {
  snippets: CodeSnippet[];
  initialCodeStates: Record<string, StudentCodeStateEntry>;
  onSaveToMemo: (content: Record<string, unknown>) => void;
};

export default function Playground({
  snippets,
  initialCodeStates,
  onSaveToMemo,
}: Props) {
  const [activeId, setActiveId] = useState<string | null>(snippets[0]?.id ?? null);
  const [codeBySnippet, setCodeBySnippet] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      snippets.map((s) => [s.id, initialCodeStates[s.id]?.code ?? s.initial_code])
    )
  );
  const [outputBySnippet, setOutputBySnippet] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      snippets.map((s) => [s.id, initialCodeStates[s.id]?.lastOutput ?? ""])
    )
  );
  // DBに保存済みの内容。現在の内容と比べて未保存の変更があるかを判定する
  const [savedBySnippet, setSavedBySnippet] = useState<
    Record<string, { code: string; output: string }>
  >(() =>
    Object.fromEntries(
      snippets.map((s) => [
        s.id,
        {
          code: initialCodeStates[s.id]?.code ?? s.initial_code,
          output: initialCodeStates[s.id]?.lastOutput ?? "",
        },
      ])
    )
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // 初期コードへのリセット時にエディタを強制再マウントさせるためのバージョンカウンタ（key に含める）
  const [resetVersionBySnippet, setResetVersionBySnippet] = useState<Record<string, number>>({});
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  // preparing は Python の実行環境を読み込んでいる間（初回のみ数秒かかる）
  const [runState, setRunState] = useState<"idle" | "preparing" | "running">("idle");
  const [stoppedByUser, setStoppedByUser] = useState(false);
  // 時間制限。モデル化とシミュレーションなど重い処理のために生徒が外せるが、保存はしない
  // （無限ループで動き続ける事故を防ぐため、ページを開き直すたびにオンに戻す）
  const [timeLimitOn, setTimeLimitOn] = useState(true);
  const [runError, setRunError] = useState<string | null>(null);
  const [pendingInput, setPendingInput] = useState<{
    prompt: string;
    resolve: (value: string) => void;
  } | null>(null);
  const [inputDraft, setInputDraft] = useState("");
  // input() に答えた値をコンソールへエコーするため、実行中のonOutputを参照できるようにする
  const onOutputRef = useRef<(text: string) => void>(() => {});
  // Python の実行環境は実行のたびに作り直さず使い回す（読み込みに数秒かかるため）。停止・時間切れで破棄されたら作り直す
  const sandboxRef = useRef<PythonSandbox | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  // 実行環境の読み込み中など、止める手段が用意される前に停止が押されたことを覚えておく
  const stopRequestedRef = useRef(false);

  // ページを離れたら実行中のコードを止め、実行環境も片付ける
  useEffect(
    () => () => {
      stopRef.current?.();
      sandboxRef.current?.dispose();
    },
    []
  );

  const isDirty = (snippetId: string) => {
    const saved = savedBySnippet[snippetId];
    return (
      (codeBySnippet[snippetId] ?? "") !== (saved?.code ?? "") ||
      (outputBySnippet[snippetId] ?? "") !== (saved?.output ?? "")
    );
  };
  const hasUnsavedChanges = snippets.some((s) => isDirty(s.id));

  // 未保存の変更がある状態でページを離れようとしたらブラウザの確認ダイアログを出す
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const activeSnippet = snippets.find((s) => s.id === activeId) ?? null;
  const output = activeId ? (outputBySnippet[activeId] ?? "") : "";

  const handleChange = (snippetId: string, value: string) => {
    setCodeBySnippet((prev) => ({ ...prev, [snippetId]: value }));
  };

  // DBへの書き込みは生徒が「保存」を押したときだけ行う
  // （編集のたびに保存すると授業中の同時編集で書き込みが膨大になるため）
  const handleSave = async () => {
    if (!activeSnippet) return;
    const snippetId = activeSnippet.id;
    const code = codeBySnippet[snippetId] ?? "";
    const lastOutput = outputBySnippet[snippetId] ?? "";
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/code-snippets/${snippetId}/state`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, lastOutput: lastOutput || null }),
      });
      if (!res.ok) throw new Error();
      setSavedBySnippet((prev) => ({ ...prev, [snippetId]: { code, output: lastOutput } }));
    } catch {
      setSaveError("保存に失敗しました。もう一度お試しください");
    } finally {
      setSaving(false);
    }
  };

  const submitPendingInput = () => {
    if (!pendingInput) return;
    // 生徒が入力した値自体もコンソール（＝メモに保存される内容）に残す。
    // これが無いとプロンプト文言だけが残り、後で見返した時に何を入力したか分からなくなる
    onOutputRef.current(inputDraft + "\n");
    pendingInput.resolve(inputDraft);
    setPendingInput(null);
  };

  const handleRun = async () => {
    if (!activeSnippet || runState !== "idle") return;
    const snippetId = activeSnippet.id;
    const code = codeBySnippet[snippetId] ?? "";
    const timeoutMs = timeLimitOn ? DEFAULT_RUN_TIMEOUT_MS : null;
    setRunState(activeSnippet.language === "python" ? "preparing" : "running");
    setStoppedByUser(false);
    stopRequestedRef.current = false;
    setOutputBySnippet((prev) => ({ ...prev, [snippetId]: "" }));
    setRunError(null);
    setPendingInput(null);

    let fullOutput = "";
    const onOutput = (text: string) => {
      fullOutput += text;
      // 無限ループのprint連発などで際限なく肥大化しないよう、直近分のみ保持する
      if (fullOutput.length > MAX_OUTPUT_CHARS) {
        fullOutput = "…（出力が多いため一部省略）\n" + fullOutput.slice(-MAX_OUTPUT_CHARS);
      }
      setOutputBySnippet((prev) => ({ ...prev, [snippetId]: fullOutput }));
    };
    onOutputRef.current = onOutput;

    try {
      if (activeSnippet.language === "python") {
        const { createPythonSandbox } = await import("@/lib/python-sandbox");
        if (!sandboxRef.current || sandboxRef.current.isDisposed()) {
          sandboxRef.current = createPythonSandbox();
        }
        const sandbox = sandboxRef.current;
        const error = await new Promise<string | null>((resolve) => {
          const run = sandbox.run(
            code,
            {
              onStarted: () => setRunState("running"),
              onOutput,
              onInputRequest: (prompt) => {
                // プロンプト文言を改行なしでコンソールに反映し、その場に入力欄が続く見た目にする
                onOutput(prompt);
                setInputDraft("");
                setPendingInput({ prompt, resolve: (value) => run.sendInput(value) });
              },
              onFinish: resolve,
            },
            { timeoutMs }
          );
          stopRef.current = run.stop;
          if (stopRequestedRef.current) run.stop();
        });
        setRunError(error);
      } else {
        const { runJavaScriptCode } = await import("@/lib/js-runner");
        const run = runJavaScriptCode(code, onOutput, { timeoutMs });
        stopRef.current = run.stop;
        if (stopRequestedRef.current) run.stop();
        const result = await run.result;
        setRunError(result.error);
      }
    } finally {
      stopRef.current = null;
      setRunState("idle");
      setPendingInput(null);
    }
  };

  const handleStop = () => {
    stopRequestedRef.current = true;
    setStoppedByUser(true);
    stopRef.current?.();
  };

  const confirmReset = () => {
    if (!activeSnippet) return;

    const snippetId = activeSnippet.id;
    const initialCode = activeSnippet.initial_code;

    setCodeBySnippet((prev) => ({ ...prev, [snippetId]: initialCode }));
    setOutputBySnippet((prev) => ({ ...prev, [snippetId]: "" }));
    setRunError(null);
    setStoppedByUser(false);
    setResetVersionBySnippet((prev) => ({ ...prev, [snippetId]: (prev[snippetId] ?? 0) + 1 }));
  };

  const handleSaveToMemo = () => {
    if (!activeSnippet) return;
    const code = codeBySnippet[activeSnippet.id] ?? "";
    const result = outputBySnippet[activeSnippet.id] ?? "";

    const content: Record<string, unknown>[] = [
      {
        type: "codeBlock",
        attrs: { language: activeSnippet.language },
        content: code ? [{ type: "text", text: code }] : [],
      },
    ];

    if (result.trim()) {
      content.push({
        type: "paragraph",
        content: [{ type: "text", text: "実行結果:" }],
      });
      content.push({
        type: "codeBlock",
        attrs: { language: null },
        content: [{ type: "text", text: result.trim() }],
      });
    }

    onSaveToMemo({ type: "doc", content });
  };

  return (
    <div className="space-y-3">
      {snippets.length === 0 || !activeSnippet ? (
        <p className="py-10 text-center text-sm text-muted-foreground">まだコード例が登録されていません</p>
      ) : (
        <>
          {/* コード例の切り替え */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            {snippets.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setActiveId(s.id);
                  setRunError(null);
                  setStoppedByUser(false);
                  setSaveError(null);
                }}
                className={`pb-0.5 border-b-2 transition-colors ${
                  activeId === s.id
                    ? "border-ink text-ink font-semibold"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {s.title}
                {isDirty(s.id) && <span aria-label="未保存の変更あり" className="text-[9px] align-[2px]"> ●</span>}
              </button>
            ))}
            <span className="ml-auto text-xs text-muted-foreground">
              {LANGUAGE_LABELS[activeSnippet.language]}
            </span>
          </div>

          <CodeEditor
            key={`${activeSnippet.id}-${resetVersionBySnippet[activeSnippet.id] ?? 0}`}
            language={activeSnippet.language}
            initialValue={codeBySnippet[activeSnippet.id] ?? ""}
            onChange={(value) => handleChange(activeSnippet.id, value)}
            onRun={handleRun}
          />

          {/* 3 つのまとまりに分ける。実行／停止（主操作）｜保存などこのサイト独自の操作｜時間制限（実行環境の設定） */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center gap-2">
              {/* 実行中は同じ場所が停止ボタンに変わる。幅を揃えて、切り替わっても周りが動かないようにする */}
              {runState === "idle" ? (
                <button
                  onClick={handleRun}
                  className="w-24 py-2 text-sm rounded-sm border border-primary bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
                >
                  ▶ 実行
                </button>
              ) : (
                <button
                  onClick={handleStop}
                  className="w-24 py-2 text-sm rounded-sm border border-red-pen bg-sheet text-red-pen font-semibold hover:bg-surface transition-colors"
                >
                  ■ 停止
                </button>
              )}
              {runState === "preparing" && (
                <span className="text-xs text-muted-foreground">準備中…（初回は少し時間がかかります）</span>
              )}
              {runState === "running" && <span className="text-xs text-muted-foreground">実行中…</span>}
            </div>

            <div role="group" aria-label="コードの保存" className="flex items-center gap-2 pl-3 border-l border-rule-strong">
              <SubmitButton
                loading={saving}
                loadingLabel="保存中..."
                disabled={!isDirty(activeSnippet.id)}
                onClick={handleSave}
                className="px-3 py-2 text-sm rounded-sm border border-ink hover:bg-surface transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                保存
              </SubmitButton>
              <button
                onClick={handleSaveToMemo}
                className="px-3 py-2 text-sm rounded-sm border border-ink hover:bg-surface transition-colors"
              >
                ノートに貼る
              </button>
              <button
                onClick={() => setResetConfirmOpen(true)}
                className="px-3 py-2 text-sm rounded-sm border border-ink hover:bg-surface transition-colors"
                title="教師が配信した初期コードに戻す"
              >
                初期コードに戻す
              </button>
            </div>

            <label
              className={`ml-auto flex items-center gap-2 text-xs ${
                runState === "idle" ? "cursor-pointer" : "opacity-50 cursor-not-allowed"
              }`}
              title={runState === "idle" ? undefined : "実行中は切り替えられません"}
            >
              <button
                type="button"
                role="switch"
                aria-checked={timeLimitOn}
                disabled={runState !== "idle"}
                onClick={() => setTimeLimitOn((v) => !v)}
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed ${
                  timeLimitOn ? "bg-ink border-ink" : "bg-sheet border-rule-strong"
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full transition-transform ${
                    timeLimitOn ? "translate-x-3 bg-sheet" : "translate-x-0.5 bg-rule-strong"
                  }`}
                />
              </button>
              時間制限（{DEFAULT_RUN_TIMEOUT_MS / 1000}秒）
            </label>
          </div>

          {!timeLimitOn && (
            <p className="-mt-1 text-xs text-red-pen">
              時間制限をオフにしています。終わらないときは「■ 停止」を押してください（ページを開き直すとオンに戻ります）
            </p>
          )}

          <div className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span>実行結果</span>
            <span className={saveError ? "text-red-pen" : ""}>
              {saveError ?? (isDirty(activeSnippet.id) ? "保存していない変更があります" : "保存済み")}
            </span>
          </div>

          {/* 実行結果は一段暗い紙に出す。エラーは赤ペン */}
          <div className="-mt-2 min-h-[120px] px-3.5 py-2.5 bg-paper border border-rule-strong font-mono text-sm leading-6 whitespace-pre-wrap">
            {output}
            {runError && (
              <p className="mt-1 font-semibold text-red-pen">{formatRunError(runError)}</p>
            )}
            {stoppedByUser && runState === "idle" && (
              <p className="mt-1 text-muted-foreground">■ 停止しました</p>
            )}
            {!output && !runError && !pendingInput && !stoppedByUser && (
              <span className="text-muted-foreground">「実行」を押すと結果がここに表示されます</span>
            )}
            {pendingInput && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitPendingInput();
                }}
                className="flex items-center gap-2 mt-1"
              >
                <input
                  autoFocus
                  value={inputDraft}
                  onChange={(e) => setInputDraft(e.target.value)}
                  className="w-44 min-w-0 px-1 py-0.5 font-mono text-sm bg-transparent border-0 border-b-[1.5px] border-ink focus:outline-none focus:border-b-[2.5px]"
                  placeholder="入力して Enter"
                />
                <button
                  type="submit"
                  className="px-2.5 py-0.5 text-xs rounded-sm border border-ink hover:bg-surface transition-colors shrink-0"
                >
                  送信
                </button>
              </form>
            )}
          </div>
          <p className="text-xs text-muted-foreground">エディタの中で Cmd / Ctrl + Enter でも実行できます</p>
        </>
      )}

      <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>初期コードにリセットしますか？</AlertDialogTitle>
            <AlertDialogDescription>
              このスニペットのコードを、教師が配信した初期コードに戻します。現在の編集内容と実行結果は失われます。リセット後に「保存」を押すと、保存済みの内容も初期コードで上書きされます。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction onClick={confirmReset}>リセットする</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import QuizQuestionEditor from "@/components/teacher/quiz-question-editor";
import type { QuizQuestionType } from "@/lib/db/quizzes";
import { textToTiptapDoc } from "@/lib/tiptap-utils";
import { toOptionTexts } from "@/lib/quiz-ordering";
import SubmitButton from "@/components/shared/submit-button";

const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  multiple_choice: "選択式",
  short_answer: "記述式",
  ordering: "並び替え",
};

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };

type QuestionFormData = {
  uid: string;
  type: QuizQuestionType;
  content: Record<string, unknown>;
  explanation: Record<string, unknown>;
  options: string[];
  correctAnswerIndex: number;
  correctAnswerText: string;
};

function createEmptyQuestion(type: QuizQuestionType): QuestionFormData {
  return {
    uid: crypto.randomUUID(),
    type,
    content: EMPTY_DOC,
    explanation: EMPTY_DOC,
    options: type === "multiple_choice" ? ["", ""] : ["", ""],
    correctAnswerIndex: 0,
    correctAnswerText: "",
  };
}

type Props = {
  lessonId: string;
  /** 作成後に戻る先（そのレッスンの科目のコンテンツ管理ページ） */
  returnHref: string;
};

export default function QuizForm({ lessonId, returnHref }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState<QuestionFormData[]>([
    createEmptyQuestion("multiple_choice"),
  ]);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState("");

  const handleImport = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(importJson);
    } catch {
      toast.error("JSONの形式が正しくありません");
      return;
    }

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !Array.isArray((parsed as Record<string, unknown>).questions)
    ) {
      toast.error("questions 配列が見つかりません");
      return;
    }

    const raw = parsed as {
      title?: string;
      questions: Record<string, unknown>[];
    };

    const imported: QuestionFormData[] = [];
    for (const q of raw.questions) {
      const type = q.type as QuizQuestionType;
      if (!["multiple_choice", "short_answer", "ordering"].includes(type)) {
        toast.error(`未対応の問題形式です: ${String(q.type)}`);
        return;
      }

      const content = textToTiptapDoc(q.content as string | undefined);
      const explanation = textToTiptapDoc(q.explanation as string | undefined);
      // 選択肢は文字列で保存する（`[10, 2, 5]` のような数値のままだと並び替えが効かない）
      const options = Array.isArray(q.options)
        ? toOptionTexts(q.options)
        : ["", ""];

      imported.push({
        uid: crypto.randomUUID(),
        type,
        content,
        explanation,
        options,
        correctAnswerIndex:
          typeof q.correctAnswerIndex === "number" ? q.correctAnswerIndex : 0,
        correctAnswerText:
          typeof q.correctAnswerText === "string" ? q.correctAnswerText : "",
      });
    }

    if (imported.length === 0) {
      toast.error("インポートできる問題がありません");
      return;
    }

    if (raw.title) setTitle(raw.title);
    setQuestions(imported);
    setImportJson("");
    setImportOpen(false);
    toast.success(`${imported.length}問をインポートしました`);
  };

  const handleContentChange = useCallback(
    (uid: string, content: Record<string, unknown>) => {
      setQuestions((prev) =>
        prev.map((q) => (q.uid === uid ? { ...q, content } : q))
      );
    },
    []
  );

  const handleExplanationChange = useCallback(
    (uid: string, explanation: Record<string, unknown>) => {
      setQuestions((prev) =>
        prev.map((q) => (q.uid === uid ? { ...q, explanation } : q))
      );
    },
    []
  );

  const updateQuestion = (uid: string, patch: Partial<QuestionFormData>) => {
    setQuestions((prev) =>
      prev.map((q) => (q.uid === uid ? { ...q, ...patch } : q))
    );
  };

  const addQuestion = () => {
    setQuestions((prev) => [...prev, createEmptyQuestion("multiple_choice")]);
  };

  const removeQuestion = (uid: string) => {
    setQuestions((prev) => prev.filter((q) => q.uid !== uid));
  };

  const addOption = (uid: string) => {
    setQuestions((prev) =>
      prev.map((q) =>
        q.uid === uid ? { ...q, options: [...q.options, ""] } : q
      )
    );
  };

  const removeOption = (uid: string, index: number) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.uid !== uid) return q;
        const options = q.options.filter((_, i) => i !== index);
        return {
          ...q,
          options,
          correctAnswerIndex:
            q.correctAnswerIndex >= options.length
              ? Math.max(0, options.length - 1)
              : q.correctAnswerIndex,
        };
      })
    );
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      toast.error("クイズのタイトルを入力してください");
      return;
    }
    if (questions.length === 0) {
      toast.error("問題を1つ以上追加してください");
      return;
    }

    const payload = {
      lessonId,
      title: title.trim(),
      questions: questions.map((q) => {
        const explanation =
          JSON.stringify(q.explanation) !== JSON.stringify(EMPTY_DOC)
            ? q.explanation
            : null;

        if (q.type === "multiple_choice") {
          return {
            type: q.type,
            content: q.content,
            explanation,
            options: q.options,
            correctAnswer: { index: q.correctAnswerIndex },
          };
        }
        if (q.type === "short_answer") {
          return {
            type: q.type,
            content: q.content,
            explanation,
            options: null,
            correctAnswer: { text: q.correctAnswerText },
          };
        }
        // ordering
        return {
          type: q.type,
          content: q.content,
          explanation,
          options: q.options,
          correctAnswer: [...q.options],
        };
      }),
    };

    setSaving(true);
    const res = await fetch("/api/quizzes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setSaving(false);

    if (res.ok) {
      toast.success("クイズを作成しました");
      router.push(returnHref);
    } else {
      toast.error("クイズの作成に失敗しました");
    }
  };

  return (
    <div className="space-y-6">
      {/* JSON インポートパネル */}
      <div className="rounded-md border border-dashed">
        <button
          type="button"
          onClick={() => setImportOpen((prev) => !prev)}
          className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium hover:bg-muted/50 transition-colors"
        >
          <span>JSON で一括インポート</span>
          <span className="text-muted-foreground text-xs">{importOpen ? "▲ 閉じる" : "▼ 開く"}</span>
        </button>
        {importOpen && (
          <div className="px-4 pb-4 space-y-2 border-t">
            <p className="text-xs text-muted-foreground pt-3">
              AI が生成した JSON を貼り付けて「インポート」を押すと、フォームに反映されます。
            </p>
            <textarea
              className="w-full h-48 border rounded-md px-3 py-2 text-xs font-mono bg-background focus:outline-none focus:ring-2 focus:ring-ring resize-y"
              placeholder={'{\n  "title": "クイズタイトル",\n  "questions": [...]\n}'}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => { setImportOpen(false); setImportJson(""); }}
                className="px-3 py-1.5 text-xs rounded border hover:bg-muted transition-colors"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleImport}
                className="px-3 py-1.5 text-xs rounded bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
              >
                インポート
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">クイズタイトル</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="例: 第1章 理解確認テスト"
          className="w-full border rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <div className="space-y-4">
        {questions.map((q, index) => (
          <div key={q.uid} className="border rounded-lg p-4 space-y-3 bg-card">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">問題 {index + 1}</span>
              <div className="flex items-center gap-2">
                <select
                  value={q.type}
                  onChange={(e) => {
                    const type = e.target.value as QuizQuestionType;
                    updateQuestion(q.uid, {
                      type,
                      options: ["", ""],
                      correctAnswerIndex: 0,
                      correctAnswerText: "",
                    });
                  }}
                  className="text-xs border rounded px-2 py-1 bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {(Object.keys(QUESTION_TYPE_LABELS) as QuizQuestionType[]).map(
                    (t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                      </option>
                    )
                  )}
                </select>
                {questions.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeQuestion(q.uid)}
                    className="text-xs text-destructive hover:underline"
                  >
                    削除
                  </button>
                )}
              </div>
            </div>

            {/* 問題文 */}
            <div>
              <p className="text-xs text-muted-foreground mb-1">問題文</p>
              <QuizQuestionEditor
                uid={q.uid}
                initialContent={q.content}
                onChange={handleContentChange}
                placeholder="問題文を入力..."
              />
            </div>

            {/* 選択式 */}
            {q.type === "multiple_choice" && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  選択肢（正解をラジオボタンで選択、最低2つ）
                </p>
                {q.options.map((opt, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`correct-${q.uid}`}
                      checked={q.correctAnswerIndex === i}
                      onChange={() => updateQuestion(q.uid, { correctAnswerIndex: i })}
                      className="shrink-0"
                    />
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const options = [...q.options];
                        options[i] = e.target.value;
                        updateQuestion(q.uid, { options });
                      }}
                      placeholder={`選択肢 ${String.fromCharCode(65 + i)}`}
                      className="flex-1 border rounded px-2 py-1 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    {q.options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeOption(q.uid, i)}
                        className="text-xs text-destructive hover:underline shrink-0"
                      >
                        削除
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => addOption(q.uid)}
                  className="text-xs text-primary hover:underline"
                >
                  + 選択肢を追加
                </button>
              </div>
            )}

            {/* 記述式 */}
            {q.type === "short_answer" && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">模範解答</p>
                <input
                  type="text"
                  value={q.correctAnswerText}
                  onChange={(e) =>
                    updateQuestion(q.uid, { correctAnswerText: e.target.value })
                  }
                  placeholder="模範解答を入力"
                  className="w-full border rounded px-2 py-1 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
            )}

            {/* 並び替え */}
            {q.type === "ordering" && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  並び替え要素（正しい順番で入力、最低2つ）
                </p>
                {q.options.map((item, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground w-4">{i + 1}.</span>
                    <input
                      type="text"
                      value={item}
                      onChange={(e) => {
                        const options = [...q.options];
                        options[i] = e.target.value;
                        updateQuestion(q.uid, { options });
                      }}
                      placeholder={`要素 ${i + 1}`}
                      className="flex-1 border rounded px-2 py-1 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    {q.options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeOption(q.uid, i)}
                        className="text-xs text-destructive hover:underline"
                      >
                        削除
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => addOption(q.uid)}
                  className="text-xs text-primary hover:underline"
                >
                  + 要素を追加
                </button>
              </div>
            )}

            {/* 解説 */}
            <div>
              <p className="text-xs text-muted-foreground mb-1">解説（任意）</p>
              <QuizQuestionEditor
                uid={`${q.uid}-explanation`}
                initialContent={q.explanation}
                onChange={handleExplanationChange}
                placeholder="解説を入力（省略可）..."
              />
            </div>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={addQuestion}
        className="w-full py-2 text-sm rounded-md border border-dashed hover:bg-muted transition-colors"
      >
        + 問題を追加
      </button>

      <SubmitButton
        loading={saving}
        loadingLabel="保存中..."
        onClick={handleSubmit}
        className="w-full py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
      >
        クイズを保存する
      </SubmitButton>
    </div>
  );
}

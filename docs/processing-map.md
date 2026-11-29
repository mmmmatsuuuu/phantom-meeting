# 処理の配置一覧

各機能の処理が、フロント・バックエンド・DB のどの層で行われているかの一覧。
どの層に何を置くべきかの方針は [アーキテクチャ > 処理の配置方針](architecture.md#処理の配置方針フロントバックエンドdb) を参照。

**機能の追加・変更で処理の置き場所が変わったら、同じ PR でこのファイルも更新する。**

## 層の表記

| 表記 | 層 | 実体 |
|---|---|---|
| フロント | ブラウザで動く処理 | Client Component（`"use client"`）、`lib/js-runner.ts`・`lib/python-sandbox.ts` |
| SC | バックエンド：Server Component | `app/**/page.tsx`・`layout.tsx` |
| API | バックエンド：API Route | `app/api/**/route.ts` |
| lib/db | バックエンド：データアクセス層 | `lib/db/*.ts`（Server Component・API Route から呼ばれる） |
| lib | バックエンド：純粋関数 | `lib/student-dashboard.ts` など |
| DB | Supabase（Postgres） | RLS・SQL 関数・トリガー・制約（`supabase/migrations/`） |

---

## 共通

### 認証・ルーティング

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | Google OAuth の開始、ログアウト | `components/shared/login-button.tsx`、`user-menu.tsx` |
| API | OAuth コールバック（セッション確立） | `app/(auth)/auth/callback/route.ts` |
| ミドルウェア | 全リクエストで JWT を検証し、未ログインなら `/login` へリダイレクト | `proxy.ts` → `lib/supabase/middleware.ts` |
| SC | ロールによるページの出し分け（教師ページは teacher/admin のみ、管理ページは admin のみ） | `app/(teacher)/layout.tsx`、`app/(admin)/layout.tsx` |
| API | API ごとのログイン・ロール確認 | `lib/api/auth.ts`（`requireUser` / `requireTeacher`） |
| API | 学年・クラスのクエリの解析と検証（学年 1〜3、クラス 1〜9。不正なら 400） | `lib/api/params.ts`（`parseGradeParam` / `parseGradeClassParams` / `parseGradeClassOrAllParams`） |
| ルーティング | 旧 URL から新 URL へのリダイレクト | `next.config.ts` |
| DB | 新規ユーザー登録時に `profiles` を自動作成（Google の表示名を初期値に） | トリガー `on_auth_user_created` → 関数 `handle_new_user()` |
| DB | 自分のロールを返す（RLS の条件で使用） | 関数 `my_role()`（`security definer`） |

---

## 生徒向け

### ホーム（`/`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | 科目ツリー・受験状況・ノート件数を取得 | `app/(student)/page.tsx` |
| lib/db | 科目→単元→レッスンをネスト select で取得 | `contents.ts` `getContents` |
| lib/db | 自分の受験記録から、クイズごとの最新得点率・受験回数を集計 | `quizzes.ts` `getStudentQuizStatuses` |
| lib/db | 自分のレッスンごとのノート件数を集計 | `memos.ts` `getMemoCountsByLesson` |
| lib | レッスンの状況（ノートの有無・小テストの得点）を算出 | `lib/student-dashboard.ts` `buildStudentDashboard` |
| SC | 科目の折りたたみ状態を Cookie から復元 | `app/(student)/page.tsx` |
| フロント | 単元ごとのルーズリーフ表示、科目の折りたたみ操作と Cookie への保存 | `components/lesson/subject-list.tsx` |
| フロント | 単元を新しい順に並べる（表示のみ）。単元内のレッスンは授業の順 | `lib/contents-order.ts` `sortUnitsNewestFirst` |

### レッスンページ（`/lessons/[lessonId]`）

**ページ表示**

| 層 | 処理 | 場所 |
|---|---|---|
| SC | レッスン・小テスト・ノートのひな形を並列取得し、続けて受験状況とコード例を並列取得して、要復習件数を算出 | `app/(student)/lessons/[lessonId]/page.tsx` |
| lib/db | レッスンを単元・科目つきでネスト select で取得 | `contents.ts` `getLessonWithUnit` |
| lib/db | 小テストと設問をネスト select で取得 | `quizzes.ts` `getQuizWithQuestions` |
| lib/db | ノートのひな形を取得 | `memo-templates.ts` `getMemoTemplate` |
| フロント | 動画・小テストのタブ切り替え、ノート・コードの紙の端のインデックス | `components/lesson/lesson-content.tsx`、`lesson-tabs.tsx`、`lesson-side-panel.tsx` |
| フロント | YouTube の埋め込み再生 | `components/lesson/video-player.tsx` |

**ノート**（DB とコードでは `memos`）

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | 最後に更新したノートを開く。まだなければ、ひな形の読み込みか白紙から始める | `components/lesson/note-section.tsx` |
| フロント | tiptap エディタでの編集（方眼・Klee One）。保存しても入力欄を空にせず続きを書ける。複数ノートの切り替え。画像の貼り付けは受け付けない | `components/lesson/note-section.tsx`、`memo-toolbar.tsx`、`lib/tiptap/note-extensions.ts` |
| API | ノートの一覧取得・作成・更新・削除（ログイン確認） | `api/memos/route.ts`、`api/memos/[memoId]/route.ts` |
| API / lib | 保存する内容の検証：tiptap の文書であること、256KB 以下であること、画像はそのレッスンのひな形にあるものだけ | `memo-templates.ts` `validateMemoContent` → `lib/tiptap-utils.ts` `findDisallowedImages` |
| lib/db | ノートの取得・作成・更新・削除 | `memos.ts` `getMemosByLessonId` / `createMemo` / `updateMemo` / `deleteMemo` |
| DB | 本人のノートのみ読み書き可（教師・管理者は閲覧可） | RLS（`memos`） |
| DB | 更新時に `updated_at` を自動更新 | トリガー `memos_set_updated_at` |

**小テスト**

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | 選択肢のシャッフル、並び替え問題のドラッグ操作、回答の入力（答案用紙） | `components/lesson/quiz-section.tsx` |
| API | 提出された回答の**採点**（選択式・並び替えを正誤判定、記述式は判定なし）と保存 | `api/quizzes/[quizId]/attempts/route.ts`（POST） |
| lib/db | 受験記録と回答詳細の保存 | `quizzes.ts` `createQuizAttempt` |
| フロント | 提出後の赤ペンの答え合わせ（○×・正解・解説・模範解答）、要復習のナッジ | `components/lesson/quiz-section.tsx` |
| API / lib/db | 直近10回の受験履歴を回答詳細つきで取得 | `api/quizzes/[quizId]/attempts/route.ts`（GET）→ `quizzes.ts` `getRecentQuizAttemptsWithAnswers` |
| DB | 受験記録・回答は本人のみ作成・閲覧可（教師は全件閲覧可） | RLS（`quiz_attempts`・`quiz_attempt_answers`） |

**コーディングプレイグラウンド**（`lessons.enable_playground` が有効なレッスンのみ）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | 初期コードと自分の保存済みコードを取得 | `app/(student)/lessons/[lessonId]/page.tsx` |
| lib/db | 初期コード一覧、自分の保存済みコード・実行結果の取得 | `code-snippets.ts` `getCodeSnippetsByLesson` / `getStudentCodeStatesByLesson` |
| フロント | Python の実行（Pyodide を jsDelivr から読み込み、sandbox 付き iframe 内の Worker で実行。実行環境は使い回し、停止・時間切れで作り直す） | `lib/python-sandbox.ts` |
| フロント | JavaScript の実行（sandbox 属性つき iframe 内で実行） | `lib/js-runner.ts` |
| フロント | 時間制限（既定 10 秒）のオン・オフと停止。設定は保存しない | `components/lesson/playground.tsx`・`lib/run-timeout.ts` |
| フロント | 「保存」ボタンで編集内容・実行結果を保存。「ノートに貼る」で開いているノートの末尾に追記 | `components/lesson/playground.tsx` |
| API / lib/db | 編集内容・実行結果の保存（存在すれば更新・なければ作成） | `api/code-snippets/[snippetId]/state/route.ts` → `code-snippets.ts` `saveStudentCodeState` |
| DB | 生徒×初期コードで1行（一意制約）。本人のみ読み書き可、教師は閲覧可 | 一意制約・RLS（`code_states`） |

### ノート一覧（`/memos`）

| 層 | 処理 | 場所 |
|---|---|---|
| lib/db | 自分の全ノートを取得 | `memos.ts` `getAllMemos` |
| SC | ノートを科目→単元→レッスンのツリーに振り分け、ノートのないレッスンを除外 | `app/(student)/memos/page.tsx` |
| フロント | 目次のスクロール連動 | `components/memos/memo-toc.tsx` |
| フロント | Markdown ファイルの生成とダウンロード | `components/memos/memo-download-button.tsx` |

### 小テスト結果（`/quiz-results`）

| 層 | 処理 | 場所 |
|---|---|---|
| lib/db | 自分の全受験記録を、科目・単元・レッスン・回答詳細つきで取得 | `quizzes.ts` `getQuizResultsByUser` |
| SC | レッスン別の統計（直近3回の最高・平均得点率）、よく間違える設問、単元平均の算出とツリー化 | `app/(student)/quiz-results/page.tsx` |
| フロント | 受験履歴の開閉 | `components/student/lesson-attempt-history.tsx` |

### AIで振り返る（`/quiz-results`・ホームの単元見出し）

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | ダイアログを開いたときだけ単元の学習データを取得（`useLazyFetch`）、ノート本文の有無の切り替え、プレビュー・文字数の表示、クリップボードへのコピー | `components/student/review-prompt-dialog.tsx` |
| フロント | プロンプトの組み立て（受験の推移・間違えた問題などの整形）と10,000字の上限処理（ノート本文の短縮・省略 → コードを後半のレッスンから取り込む） | `lib/review-prompt.ts` `buildReviewPrompt`（純粋関数。単体テストあり） |
| API | ログイン確認（本人のデータのみ返す） | `api/units/[unitId]/review-data/route.ts` |
| lib/db | 単元→レッスン→小テストの設問・初期コードをネスト select で取得し、本人の受験記録（回答をネスト）・ノート・コードの保存内容の3クエリを並列取得。問題文・ノートの tiptap JSON のテキスト化、回答・正解のテキスト化 | `review.ts` `getUnitReviewData`（回答・正解のテキスト化は `quizzes.ts` `toAnswerText` / `toCorrectAnswerText`） |
| DB | 本人のデータは既存の RLS の範囲で読める。教師・管理者は RLS 上全生徒を読めるため、lib/db ですべて本人の ID で絞り込む | RLS（`quiz_attempts`・`memos`・`code_states`） |

### プロフィール（`/profile`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | 自分のプロフィールを取得 | `app/(student)/profile/page.tsx` |
| フロント | 編集フォーム | `components/profile/profile-edit-form.tsx` |
| API | ログイン確認、他人を更新する場合は教師のみ許可、更新項目（表示名・学籍番号・備考）の組み立て | `api/profile/route.ts` |
| DB | 本人は自分を閲覧・更新可、教師は生徒を閲覧・更新可、管理者は全件。`role` を変更できるのは管理者のみ | RLS（`profiles`） |

---

## 教師向け

### 教師ハブ（`/teacher`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | 各機能へのリンクのみ（データ取得なし） | `app/(teacher)/teacher/page.tsx` |

### コンテンツ管理・レッスン登録・編集（`/teacher/contents/[subjectId]`、`/teacher/lessons/new`、`/teacher/lessons/[lessonId]/edit`）

| 層 | 処理 | 場所 |
|---|---|---|
| lib/db | 科目ツリーの取得 | `contents.ts` `getContents` |
| SC | `/teacher/contents` は先頭の科目のページへリダイレクト。`[subjectId]` はツリーから該当科目を取り出し、なければ 404 | `app/(teacher)/teacher/contents/page.tsx`、`contents/[subjectId]/page.tsx` |
| フロント | 科目タブの表示・切り替え（科目の追加後は新しい科目のページへ、削除後は `/teacher/contents` へ移動） | `components/teacher/subject-tabs.tsx`、`contents-manager.tsx` |
| フロント | 単元を新しい順（order の降順、同じ order なら作成日時の新しい順）に並べる。単元内のレッスンは授業の順 | `lib/contents-order.ts` `sortUnitsNewestFirst` |
| フロント | 科目・単元の作成・名前変更・削除、レッスン削除の操作 | `components/teacher/contents-manager.tsx` |
| フロント | レッスン登録フォーム（YouTube URL・初期コード）。発問はノートのひな形に入れるため、登録フォームでは扱わない | `components/teacher/lesson-new-form.tsx` |
| フロント | レッスン編集フォーム（タイトル・YouTube URL）。登録・編集のあとは、そのレッスンの科目のページ（`/teacher/contents/[subjectId]`）に戻る | `components/teacher/lesson-edit-form.tsx` |
| API | 教師確認と入力値の検証 | `api/contents/**/route.ts` |
| lib/db | 科目・単元の作成・更新・削除 | `contents.ts` |
| lib/db | レッスンの作成：単元内のレッスン数から表示順を決め、レッスン→初期コードの順に挿入 | `contents.ts` `createLesson` |
| API / lib/db | レッスンの更新：`PUT /api/contents/lessons/[lessonId]` は、プレイグラウンドの切り替え（`enablePlayground`）か、タイトル・URL の変更（`title` と `youtubeUrl`）のどちらかを受ける | `api/contents/lessons/[lessonId]/route.ts` → `contents.ts` `updateLesson` |
| DB | コンテンツの作成・更新・削除は教師のみ、閲覧は認証ユーザー全員 | RLS（`subjects`・`units`・`lessons`） |
| DB | レッスン削除時に、ノート・ひな形・小テストなどを連鎖削除 | 外部キーの `on delete cascade` |

### ノートのひな形（`/teacher/lessons/[lessonId]/note-template`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | レッスンとひな形を並列取得 | `app/(teacher)/teacher/lessons/[lessonId]/note-template/page.tsx` |
| フロント | 生徒のノートと同じ見た目のエディタで編集、画像の貼り付け（アップロード）、JSON の読み込み | `components/teacher/note-template-editor.tsx` |
| API | 教師確認と tiptap の文書か・256KB 以下かの検証、保存・削除 | `api/lessons/[lessonId]/memo-template/route.ts` |
| API | 画像のアップロード（教師のみ。ImageKit の `note-template-images` フォルダに置く） | `api/images/upload/route.ts` |
| lib/db | ひな形の取得・保存（upsert）・削除 | `memo-templates.ts` |
| DB | 閲覧は認証ユーザー全員、作成・更新・削除は教師・管理者 | RLS（`memo_templates`） |

### 小テスト作成・編集（`/teacher/lessons/[lessonId]/quiz/new`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | レッスンと既存の小テストを取得 | `app/(teacher)/teacher/lessons/[lessonId]/quiz/new/page.tsx` |
| フロント | 作成フォーム（JSON インポート対応）、既存小テストへの設問追加・削除 | `components/teacher/quiz-form.tsx`、`quiz-existing.tsx` |
| フロント | 設問エディタ（tiptap・画像の貼り付け） | `components/teacher/quiz-question-editor.tsx` |
| API | 教師確認と入力値の検証 | `api/quizzes/route.ts`、`api/quizzes/[quizId]/**`、`api/quiz-questions/[questionId]/route.ts` |
| lib/db | 小テスト・設問の作成・追加・削除 | `quizzes.ts` `createQuiz` / `addQuizQuestion` / `deleteQuizQuestion` / `deleteQuiz` |
| API | 画像を ImageKit にアップロード・削除（秘匿キーを使用、画像形式・5MB 以下を検証。小テストの画像は `quiz-images` フォルダに置く） | `api/images/upload/route.ts`、`api/images/[fileId]/route.ts` |
| DB | 小テスト・設問の作成・更新・削除は教師のみ | RLS（`quizzes`・`quiz_questions`） |

### プレイグラウンド管理（`/teacher/lessons/[lessonId]/code-snippets`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | レッスンと初期コード一覧を取得 | `app/(teacher)/teacher/lessons/[lessonId]/code-snippets/page.tsx` |
| フロント | 有効/無効の切り替え、初期コードの追加・編集・削除・並び替え | `components/teacher/code-snippets-manager.tsx` |
| API | 教師確認と入力値の検証 | `api/contents/lessons/[lessonId]/route.ts`、`api/lessons/[lessonId]/code-snippets/**`、`api/code-snippets/[snippetId]/route.ts` |
| lib/db | 初期コードの CRUD。並び替えは隣の行と `order` を入れ替える2回の更新 | `code-snippets.ts` |
| DB | 初期コードの作成・更新・削除は教師のみ | RLS（`code_snippets`） |

### 生徒一覧（`/teacher/students`）

| 層 | 処理 | 場所 |
|---|---|---|
| lib/db | 生徒ロールの全プロフィールを取得 | `users.ts` `getAllProfiles` |
| フロント | 学年・クラスの絞り込み、並べ替え、インライン編集 | `components/teacher/students-table.tsx` |
| API | プロフィール更新（教師による生徒の更新） | `api/profile/route.ts` |

### 生徒個人詳細（`/teacher/students/[userId]`）

| 層 | 処理 | 場所 |
|---|---|---|
| SC | 生徒のプロフィール取得（生徒ロール以外は 404） | `app/(teacher)/teacher/students/[userId]/page.tsx` |
| lib/db | 生徒の受験状況・ノート件数の集計 | `quizzes.ts` `getStudentQuizStatuses`、`memos.ts` `getMemoCountsByLesson` |
| lib | サマリー・レッスンのバッジの算出（生徒ホームと同じ関数） | `lib/student-dashboard.ts` `buildStudentDashboard` |

### 分析：単元別（`/teacher/analytics/units`）

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | 学年・クラス・科目の選択（`useLazyFetch` で取得）、単元を新しい順（order の降順）に並べ替え、正答率による色分け、設問の Tooltip、小テスト・単元・科目の平均正答率の表示 | `components/teacher/quiz-analytics.tsx` |
| API | 教師確認、学年・クラスの検証 | `api/teacher/quiz-analytics/route.ts` |
| lib/db | 科目→単元→レッスン→小テスト→設問をネスト select で取得し、RPC の集計結果から設問別の正答率と平均正答率を算出して単元→レッスンの入れ子で組み立て（小テスト平均＝記述式を除く全回答の正答率、単元・科目平均＝その中の小テスト平均の単純平均） | `quizzes.ts` `getQuizAnalytics` |
| lib | 学年・クラスから学籍番号の範囲を算出 | `lib/student-number.ts` `studentNumberRange`（学籍番号から学年・クラスを取り出す `gradeOf` / `classOf` も同ファイル） |
| DB | 対象生徒×小テストごとの最新受験を特定し、設問ごとの正答数・回答数を集計 | RPC `quiz_question_stats` |

### 分析：レッスン別（`/teacher/analytics/lessons`）

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | 学年・クラス・科目・レッスンの選択（クラスは必須。学年全体は扱わない）、サブタブ（小テスト／コード／ノート）の切り替え | `components/teacher/lesson-analytics.tsx` |
| フロント | 各タブ（小テスト・コード・ノート）はタブを開いたときだけ取得し、同じ条件で取得済みなら再取得しない。条件を切り替えた後に届いた古いレスポンスは破棄。コード・ノートは非表示にするだけでアンマウントしない | `components/teacher/lesson-analytics.tsx`、`lib/hooks/use-lazy-fetch.ts` |
| フロント | 小テスト：生徒×設問の表、正誤（○／✕。誤答はホバーで生徒の回答と正解）・記述内容の表示。小テストのないレッスンはその旨を表示 | `components/teacher/lesson-analytics.tsx` |
| フロント | 小テスト：受け取ったクラス分の結果から、クラス平均得点率（受験者の得点率の平均）と設問ごとのクラスの正答率（記述式を除く）を算出（JS） | `components/teacher/lesson-analytics.tsx` |
| API | 小テスト：教師確認、学年・クラスの検証（どちらも必須） | `api/teacher/lessons/[lessonId]/quiz-analytics/route.ts` |
| lib/db | 小テスト：レッスン→小テスト→設問、クラスの生徒、ノート、受験記録（回答をネスト）の4クエリを並列取得し、生徒ごとの最新受験の特定・回答の表示用テキスト化・ノート件数の集計（JS）、正解テキストの組み立て | `quizzes.ts` `getLessonQuizResultsByStudent` |
| フロント | コード：生徒ごとのカード表示、編集した人数（全体・初期コードごと）の表示 | `components/teacher/lesson-code-cards.tsx` |
| API | コード：教師確認、学年・クラスの検証（どちらも必須） | `api/teacher/lessons/[lessonId]/code-analytics/route.ts` |
| lib/db | コード：レッスン→初期コード、クラスの生徒、保存内容（初期コードのレッスンと学籍番号で絞り込み）の3クエリを並列取得し、生徒ごとに振り分け（JS） | `code-snippets.ts` `getLessonCodeStatesByStudent` |
| フロント | ノート：生徒ごとのカード表示（クラス全員分を1リクエストで取得）、ノートを書いた人数・合計件数の表示 | `components/teacher/lesson-memo-cards.tsx` |
| API | ノート：教師確認、学年・クラスの検証（どちらも必須） | `api/teacher/lessons/[lessonId]/memos/route.ts` |
| lib/db | ノート：クラスの生徒と、クラス全員分のノート（学籍番号で絞り込み）の2クエリを並列取得し、生徒ごとに振り分け（JS） | `memos.ts` `getLessonMemosByClass` |
| DB | 教師は全生徒の受験記録・ノート・コードを閲覧可 | RLS（`quiz_attempts`・`quiz_attempt_answers`・`memos`・`code_states`） |

### 分析：生徒別（`/teacher/analytics/students`）

| 層 | 処理 | 場所 |
|---|---|---|
| lib/db | 生徒ロールの全プロフィールを取得 | `users.ts` `getAllProfiles` |
| フロント | 表示名・学籍番号での絞り込み、学籍番号の「○年○組○番」表記、生徒個人詳細へのリンク | `components/teacher/student-picker.tsx` |

### データエクスポート（`/teacher/data-export`）

| 層 | 処理 | 場所 |
|---|---|---|
| フロント | 学年・科目・単元の選択、CSV のダウンロード（Blob）、AI 分析用プロンプトのテンプレート表示とコピー | `components/teacher/data-export.tsx` |
| API | 教師確認、CSV の生成（エスケープ・ラベル付け）とファイル名の決定 | `api/teacher/units/[unitId]/quiz-export/route.ts`、`memo-export/route.ts` |
| lib/db | 小テスト：単元→レッスン→小テスト→設問、学年の生徒（人数・クラス一覧用）、RPC を並列取得し、正答率（全体・クラス別）と回答分布の割合を算出して組み立て | `quizzes.ts` `getUnitQuizResultsForExport` |
| DB | 小テスト：最新受験を特定し、設問ごとにクラス別の正答数・回答数、選択肢ごとの回答数、記述式の回答からランダムに3件を集計 | RPC `unit_quiz_export_stats` |
| lib/db | ノート：単元→レッスン、学年の生徒数、RPC を並列取得し、1人分のノートを300文字で切り詰めてレッスン順に組み立て | `memos.ts` `getUnitMemoSamplesForExport` |
| DB | ノート：レッスンごとに、テキストのあるノートを書いた生徒から各クラス2人ずつ（10人未満なら10人までランダムに追加）を抽出し、1人分のノートのテキストを作成日時順に「／」で結合（学籍番号・氏名は返さない） | RPC `unit_memo_export_samples`、関数 `tiptap_to_text` |

---

## DB 側の処理

### SQL 関数・トリガー

| 名前 | 種類 | 処理 | 定義 |
|---|---|---|---|
| `my_role()` | 関数（`security definer`） | ログインユーザーのロールを返す。RLS の条件で使用 | `20260308000002_rls.sql` |
| `handle_new_user()` | トリガー関数（`security definer`） | `auth.users` への登録時に `profiles` を作成 | `20260308000001_init_schema.sql` |
| `on_auth_user_created` | トリガー | 上記を `auth.users` の INSERT 後に実行 | 同上 |
| `set_updated_at()` / `memos_set_updated_at` | トリガー | `memos` 更新時に `updated_at` を更新 | 同上 |
| `tiptap_to_text(doc)` | 関数 | tiptap の JSON からテキストを取り出す（アプリの `tiptapDocToText` と同じ規則）。`unit_memo_export_samples` で使用 | `20260930000001_unit_export_stats.sql` |
| `maker_viewable_event_ids()` | 関数（`security definer`） | ログインユーザーのクラスが作品展を閲覧できる課題の ID を返す。`maker_submissions` の RLS で `event_id in (select ...)` として使い、1 クエリにつき 1 回だけ評価する | `20261104000003_maker_gallery_rls.sql` |

### アプリから呼び出す SQL 関数（RPC）

すべて `security invoker`（呼び出したユーザーの RLS が効く）で、未ログイン（anon）からは実行できない。

| 名前 | 処理 | 呼び出し元 | 定義 |
|---|---|---|---|
| `quiz_question_stats(subject_id, min, max)` | 科目内の小テストについて、学籍番号が範囲内の生徒ごとに最新受験を特定し、設問ごとの正答数・回答数（記述式を除く）を返す | `quizzes.ts` `getQuizAnalytics` | `20260928000001_quiz_question_stats.sql` |
| `unit_quiz_export_stats(unit_id, min, max)` | 単元内の小テストについて、学籍番号が範囲内の生徒ごとに最新受験を特定し、設問ごとにクラス別の正答数・回答数、選択肢ごとの回答数、記述式の回答のランダム3件を返す | `quizzes.ts` `getUnitQuizResultsForExport` | `20260930000001_unit_export_stats.sql` |
| `unit_memo_export_samples(unit_id, min, max)` | 単元内のレッスンごとに、各クラス2人ずつ（10人未満なら10人まで追加）の生徒を抽出し、1人分のノートのテキストを結合して返す | `memos.ts` `getUnitMemoSamplesForExport` | 同上 |

自由制作の 2 つは、例外として `security definer`（RLS を越えて読み書きするため、関数の中で本人と条件を確かめる）。

| 名前 | 処理 | 呼び出し元 | 定義 |
|---|---|---|---|
| `maker_can_view_gallery(event_id)` | ログインユーザーのクラスが、その課題の作品展を閲覧できるか（`maker_viewable_event_ids()` を使う） | `maker.ts` `canViewMakerGallery` | `20261101000001_maker_festival.sql`、`20261104000003_maker_gallery_rls.sql` |
| `submit_maker_work(event_id)` | 本人の下書きを提出物にコピーする（生徒に `hidden_at` を書き換えさせないため、提出物への書き込みはこの関数だけ） | `maker.ts` `submitMakerWork` | `20261101000001_maker_festival.sql` |

### RLS の概要

| テーブル | 閲覧 | 作成・更新・削除 |
|---|---|---|
| `profiles` | 本人／教師は生徒のみ／管理者は全件 | 本人が更新（`role` は変更不可）／教師は生徒を更新（`role` は変更不可）／管理者は全件更新（作成はトリガー） |
| `subjects`・`units`・`lessons` | 認証ユーザー全員 | 教師・管理者のみ |
| `quizzes`・`quiz_questions` | 認証ユーザー全員 | 教師・管理者のみ |
| `code_snippets` | 認証ユーザー全員 | 教師・管理者のみ |
| `memos` | 本人／教師・管理者は全件 | 本人のみ |
| `memo_templates` | 認証ユーザー全員 | 教師・管理者のみ |
| `quiz_attempts`・`quiz_attempt_answers` | 本人／教師・管理者は全件 | 作成は本人のみ（更新・削除なし） |
| `code_states` | 本人／教師・管理者は全件 | 作成・更新は本人のみ |
| `maker_submissions` | 本人／教師・管理者は全件／作品展を開放されたクラスの生徒は公開中の作品 | 作成・更新は `submit_maker_work` 経由のみ／公開停止は教師・管理者 |

### インデックス（主キー・一意制約以外）

| テーブル | 列 |
|---|---|
| `quiz_attempts` | `(quiz_id, user_id, submitted_at desc)`（最新受験の特定用） |
| `quiz_attempt_answers` | `attempt_id`、`question_id` |
| `code_snippets` | `lesson_id` |
| `code_states` | `snippet_id` |
| `maker_submissions` | `(event_id, student_number)`（作品展をクラス単位で取得する用） |

---

## 行数上限（1000行）の影響を受ける箇所

Supabase の `max_rows = 1000` により、1リクエストで1000行を超えるデータは打ち切られる（[詳細](architecture.md#集計をどこでやるか)）。以下は、データ量によって上限に達しうる箇所。

| 関数 | 取得対象 | 上限に達する条件 |
|---|---|---|
| `quizzes.ts` `getLessonQuizResultsByStudent` | 1レッスン×1クラスの受験記録 | 1クラスの受験記録が1000件を超える場合（40人なら1人平均25回以上の再受験）。回答は受験記録にネストしているため対象外 |
| `code-snippets.ts` `getLessonCodeStatesByStudent` | 1レッスン×1クラスの保存内容 | 1クラスの生徒数×初期コード数が1000を超える場合（40人なら初期コード25個以上） |
| `memos.ts` `getLessonMemosByClass` | 1レッスン×1クラスのノート | 1クラスのノートが1000件を超える場合（40人なら1人平均25件以上） |
| `users.ts` `getAllProfiles` | 全生徒のプロフィール | 生徒数が1000人を超える場合 |

1人分のデータだけを取る関数（`getStudentQuizStatuses`・`getMemoCountsByLesson`・`getAllMemos`・`getQuizResultsByUser`・`getUnitReviewData`）は、1人の件数が1000を超えない限り影響しない。

# アーキテクチャ

## データアクセス方針

```
[Server Component]  [Client Component]
        |                   |
        |             [API Route]      ← Client からの書き込み・フィルタ操作に応じた読み取り
        |                   |
        +-------+   +-------+
                |   |
          [src/lib/db/]               ← 全データアクセスロジックを集約
                |
          [Supabase]                  ← RLS・SQL関数（RPC）・トリガー・制約
```

### 各層の責務

| 層 | 役割 |
|---|---|
| `src/lib/db/` | Supabaseクエリを関数として集約。Server Component・API Route 両方から呼ぶ |
| Server Component | `lib/db/` を直接呼び出してSSRでデータ取得（一覧・詳細の表示） |
| API Route | Client Component からの mutation（ノート・レッスン登録）、秘匿キーが必要な処理（画像アップロード等）、Client Component のフィルタ操作に応じた読み取り（分析・エクスポート）、操作したときだけ必要になるデータの読み取り（「AIで振り返る」ダイアログ） |
| Client Component | API Route 経由で読み書き、または Server Component から props を受け取る |

### API Route が必要なケース
- Client Component からの書き込み（POST / PUT / DELETE）
- サーバー秘匿キーが必要な処理（ImageKit アップロード等）
- Client Component の操作（学年・クラスの選択など）に応じて読み取り直す必要がある処理（教師向け分析・CSV エクスポート）
- 操作したときだけ必要になり、ページ表示時に取得すると無駄になるデータの読み取り（「AIで振り返る」ダイアログを開いたときの学習データ）

---

## 処理の配置方針（フロント／バックエンド／DB）

どの処理をどの層に置くかの判断基準。各機能で実際にどの層が何をしているかは [処理の配置一覧](processing-map.md) にまとめている。

### 各層に置く処理・置かない処理

| 層 | 置く処理 | 置かない処理 |
|---|---|---|
| **フロント**（Client Component・`lib/` のブラウザ実行コード） | 入力・選択の状態管理、表示用の整形（色分け・ラベル・並べ替え）、受け取った少量データのグループ化、ブラウザ内で完結する処理（コード実行・ファイル生成） | 権限の判定、正誤判定など結果の確定、大量データの集計 |
| **バックエンド**（Server Component・API Route・`lib/db/`） | 認証・ロールの確認、入力値の検証、正誤判定・採点、複数クエリの組み立て、少〜中規模データの整形・集計、CSV 生成 | 1000行を超えうる生データの集計 |
| **DB**（Supabase） | アクセス制御（RLS）、大量の行を集計して小さな結果にする処理（SQL 関数 / RPC）、整合性の保証（外部キー・一意制約・CASCADE）、行の作成・更新に連動する処理（トリガー） | 表示の都合によるロジック |

### 集計をどこでやるか

判断基準は「**DB から返ってくる行数が、上限や通信量の問題になるか**」。

Supabase（PostgREST）は1リクエストで返す行数に上限がある（`supabase/config.toml` の `max_rows = 1000`。本番の既定値も同じ）。この上限はクエリ側の `.limit()` より優先されるため、`.limit(20000)` と書いても1000行で打ち切られる。打ち切りはエラーにならず、**古いデータが静かに欠ける**形で現れる。

| 状況 | 置き場所 | 例 |
|---|---|---|
| 返る行数が常に少ない（数十〜数百行） | `lib/db/` でネスト select → JS で整形 | 科目・単元・レッスンのツリー、1生徒分のノート件数 |
| 行数が生徒数・受験回数に比例して増え、1000行を超えうる | **DB の SQL 関数（RPC）で集計**し、結果だけ返す | 学年全体の設問別正答率、学年全体のノート件数 |
| 集計ではなく中身そのものを表示し、1000行を超えうる | まず対象を絞れないか検討する（画面の単位を小さくして上限内に収める）。絞れない場合は `lib/db/` で `.range()` によるページ取得 | レッスン別分析はクラス単位に限定（1クラスなら受験記録・ノートは上限内） |

RPC は「多くの行を集計して小さな結果にする」ために使う。個別のデータ（生徒ごとの回答内容など）を JSON に詰めて行数を減らす目的では使わない。

複数テーブルを跨ぐ取得は、引き続き可能な限りネスト select（例: `subjects(*, units(*, lessons(*)))`）で1クエリにまとめる。リクエスト数を増やす方法（`.in()` のチャンク分割、生徒ごとの個別 fetch など）は無料枠の制約から避け、行数が多いものは RPC にする。

### SQL 関数（RPC）のルール

- マイグレーション（`supabase/migrations/`）で定義する。ダッシュボードから直接作らない
- 原則 `security invoker` とし、呼び出したユーザーの権限で実行して RLS を効かせる。`security definer` は `my_role()` のように RLS を越える必要がある場合に限る
- アプリからの呼び出しは、対応する `lib/db/` の関数1か所にまとめる。`supabase.rpc()` をページやコンポーネントから直接呼ばない
- 関数を追加・変更したら [処理の配置一覧](processing-map.md) も同じ PR で更新する

---

## 認証まわりの方針（Supabase 無料枠のレート制限対策）

Supabase 無料枠の Auth API 呼び出し回数を抑えるため、認証確認は以下の階層に一元化している。

| 層 | 実装 | 役割 |
|---|---|---|
| ミドルウェア（`proxy.ts` → `lib/supabase/middleware.ts`） | `supabase.auth.getClaims()` | 全リクエストで JWT を検証する唯一の場所。JWT Signing Keys（非対称鍵）移行済みのためローカル検証で完結し、Auth サーバーへの通信は発生しない |
| `lib/supabase/server.ts` の `getUser()` | Cookie セッションを読むだけ（`React.cache` でリクエスト内メモ化） | ミドルウェアで検証済みの前提で、下流では再検証しない |
| `lib/supabase/server.ts` の `getUserProfile()` | `getUser()` + `profiles` から role・display_name を1回だけ取得（`React.cache`） | Server Component・API Route で「誰が・どのロールか」が必要な箇所は必ずこれ経由にする |
| `lib/api/auth.ts` の `requireUser()` / `requireTeacher()` | API Route 用のガード。401/403 レスポンスを組み立てて返す | API Route で認証・ロールチェックを行う際は個別に `getSession()` や `profiles` クエリを書かず、これらのヘルパーを使う |

**新しいページ・API Route・`lib/db/` 関数を書く際は `supabase.auth.getUser()` / `getSession()` を直接呼ばないこと。** 上記のヘルパー経由にすることで、1リクエストあたりの Auth 通信・`profiles` クエリを最小限に保つ。

複数テーブルを跨ぐ集計（分析・エクスポート系）をどこで行うかは、上の「処理の配置方針」を参照。

---

## UIレイアウト（レッスンページ）

```
┌───────────────────────┬────────────────────┐
│  [動画] [小テスト]    │  [ノート] [コード] │
│                       │                    │
│   動画 or 小テスト    │   ノート（tiptap） │
│                       │   or プレイグラウンド │
│                       │                    │
└───────────────────────┴────────────────────┘
```

- PC での利用を前提に、左右に並べる（スマホには対応しない）
- 左：動画と小テストをタブで切り替える
- 右：ノート。`lessons.enable_playground` が有効なレッスンでは、紙の端のインデックスでコードに切り替えられる
- 切り替えても、ノートとプレイグラウンドはアンマウントせず非表示にするだけ（未保存の内容を失わないため）

---

## フォルダ構成

```
src/
├── app/
│   ├── (auth)/                                          # ログイン・コールバック
│   │   ├── login/page.tsx
│   │   ├── login/dev/route.ts                           # 開発環境専用のダミーアカウントでのログイン（本番では 404）
│   │   └── auth/callback/route.ts
│   ├── (admin)/                                         # 管理者用ルートグループ
│   │   └── layout.tsx                                   # admin ロール確認のみ（配下ページは現状なし）
│   ├── (teacher)/                                       # 教師用ページ群
│   │   ├── layout.tsx                                   # teacher/admin ロール確認
│   │   └── teacher/
│   │       ├── page.tsx                                 # 教師ハブ（授業をつくる／生徒をみる の2グループ導線）
│   │       ├── contents/
│   │       │   ├── page.tsx                             # 先頭の科目のページへリダイレクト（科目0件なら科目追加のみ表示）
│   │       │   └── [subjectId]/page.tsx                 # 科目ごとの単元・レッスン管理（レッスン登録・小テスト作成もここから遷移）
│   │       ├── lessons/
│   │       │   ├── new/page.tsx                         # レッスン登録
│   │       │   └── [lessonId]/
│   │       │       ├── edit/page.tsx                    # レッスンの編集（タイトル・YouTube URL）
│   │       │       ├── quiz/new/page.tsx                # 小テスト作成
│   │       │       ├── code-snippets/page.tsx           # コーディングプレイグラウンド管理（有効化・初期コード）
│   │       │       └── note-template/page.tsx          # ノートのひな形の編集
│   │       ├── analytics/                                # 分析（タブ統合。/analytics 自体は next.config.ts で /analytics/units へリダイレクト）
│   │       │   ├── layout.tsx                            # タブ切り替えUI（単元別／レッスン別／生徒別）
│   │       │   ├── units/page.tsx                         # 単元別：授業×設問の正答率ヒートマップ（小テスト・単元・科目の平均つき）
│   │       │   ├── lessons/page.tsx                       # レッスン別：小テスト/コード/ノートのサブタブ
│   │       │   └── students/page.tsx                      # 生徒別：検索付き生徒リスト→個人詳細へ
│   │       ├── students/
│   │       │   ├── page.tsx                               # 生徒一覧（検索・インライン編集）
│   │       │   └── [userId]/page.tsx                      # 生徒個人詳細（サマリー・単元別・レッスン別）
│   │       ├── maker/                                     # 自由制作：課題の一覧と作成、課題の設定、提出状況
│   │       └── data-export/page.tsx                       # 小テスト結果・ノートの CSV エクスポート
│   ├── (student)/                                       # 生徒用ページ群
│   │   ├── layout.tsx                                   # ログイン確認
│   │   ├── page.tsx                                     # 目次（単元ごとのルーズリーフ）
│   │   ├── lessons/[lessonId]/page.tsx                  # レッスンページ（動画・小テスト・ノート・コード）
│   │   ├── memos/page.tsx                               # ノート一覧・Markdownダウンロード
│   │   ├── maker/[eventId]/                             # 自由制作：制作・提出（page.tsx）、作品展（gallery/）
│   │   ├── quiz-results/page.tsx                        # 小テスト受験履歴一覧
│   │   └── profile/page.tsx                             # プロフィール編集
│   ├── api/
│   │   ├── code-snippets/[snippetId]/
│   │   │   ├── route.ts                                 # 初期コード更新・削除（teacher/admin）
│   │   │   └── state/route.ts                           # 生徒の編集内容の保存（本人のみ）
│   │   ├── contents/
│   │   │   ├── lessons/route.ts                         # レッスン作成（初期コードも一括）
│   │   │   ├── lessons/[lessonId]/route.ts              # プレイグラウンド有効/無効の切り替え・レッスン削除
│   │   │   ├── subjects/route.ts                        # 科目作成
│   │   │   ├── subjects/[subjectId]/route.ts            # 科目更新・削除
│   │   │   ├── units/route.ts                           # 単元作成
│   │   │   └── units/[unitId]/route.ts                  # 単元更新・削除
│   │   ├── images/
│   │   │   ├── upload/route.ts                          # ImageKit アップロード（教師のみ。用途ごとにフォルダを分ける）
│   │   │   └── [fileId]/route.ts                        # ImageKit 削除（教師のみ）
│   │   ├── lessons/[lessonId]/memo-template/route.ts    # ノートのひな形の保存・削除（teacher/admin）
│   │   ├── lessons/[lessonId]/code-snippets/
│   │   │   ├── route.ts                                 # 初期コード追加（teacher/admin）
│   │   │   └── [snippetId]/move/route.ts                # 初期コードの並び替え（teacher/admin）
│   │   ├── maker/events/                                # 自由制作：課題・下書き・提出・公開停止・作品展の開放・書き出し
│   │   ├── memos/
│   │   │   ├── route.ts                                 # ノート一覧・作成
│   │   │   └── [memoId]/route.ts                        # ノート更新・削除
│   │   ├── profile/route.ts                             # プロフィール更新
│   │   ├── quiz-questions/[questionId]/route.ts         # 問題削除
│   │   ├── quizzes/
│   │   │   ├── route.ts                                 # クイズ作成
│   │   │   └── [quizId]/
│   │   │       ├── route.ts                             # クイズ削除
│   │   │       ├── attempts/route.ts                    # 提出・受験履歴取得
│   │   │       └── questions/route.ts                   # 問題追加
│   │   ├── units/[unitId]/review-data/route.ts          # AIで振り返る：本人の1単元分の学習データ
│   │   └── teacher/
│   │       ├── quiz-analytics/route.ts                  # 単元別ヒートマップ用データ
│   │       ├── lessons/[lessonId]/
│   │       │   ├── memos/route.ts                         # レッスン別：クラス全員分のノート（生徒ごと）
│   │       │   ├── quiz-analytics/route.ts                # レッスン別：生徒×設問の回答一覧
│   │       │   └── code-analytics/route.ts                # レッスン別：生徒×コードスニペットの実行状況
│   │       └── units/[unitId]/
│   │           ├── memo-export/route.ts                   # ノート CSV エクスポート
│   │           └── quiz-export/route.ts                   # 小テスト結果 CSV エクスポート
│   ├── icon.tsx                                  # Favicon（ヤギの顔を切り出して生成。src/lib/mascot-icon.tsx）
│   ├── apple-icon.tsx                            # ホーム画面用アイコン（紙の色の背景つき）
│   ├── not-found.tsx                             # 404（ヤギが食べてしまったページ）
│   ├── layout.tsx                                       # ルートレイアウト
│   └── globals.css
├── components/
│   ├── ui/                                              # shadcn/ui コンポーネント
│   ├── lesson/                                          # レッスンページ用
│   │   ├── lesson-content.tsx
│   │   ├── lesson-tabs.tsx
│   │   ├── lesson-side-panel.tsx                        # ノート/コードを紙の端のインデックスで切り替え（enable_playgroundで出し分け）
│   │   ├── playground.tsx                               # コーディングプレイグラウンド本体（実行・実行結果・ノートに貼る）
│   │   ├── code-editor.tsx                              # CodeMirror 6 ラッパー
│   │   ├── note-section.tsx                      # ノート（DB では memos）。ひな形の読み込み・保存して続きを書く・複数ノートの切り替え
│   │   ├── memo-toolbar.tsx
│   │   ├── quiz-section.tsx                             # 小テスト（答案用紙と赤ペンの答え合わせ・DnD対応・提出後の要復習ナッジ）
│   │   ├── subject-list.tsx                             # 目次（単元ごとのルーズリーフ。ノートの有無と小テストの得点）
│   │   └── video-player.tsx
│   ├── maker/                                           # 自由制作（制作画面・作品展・提出状況・課題の設定・作品展の開放）
│   ├── student/
│   │   ├── lesson-attempt-history.tsx                   # 小テスト結果一覧の受験履歴表示
│   │   └── review-prompt-dialog.tsx                     # 「AIで振り返る」ダイアログ（プロンプトのプレビュー・コピー）
│   ├── memos/
│   │   ├── memo-download-button.tsx                     # Markdownダウンロード
│   │   └── memo-toc.tsx                                 # 目次（IntersectionObserver）
│   ├── profile/
│   │   └── profile-edit-form.tsx
│   ├── shared/
│   │   ├── nav-bar.tsx
│   │   ├── site-logo.tsx                         # ヘッダーのロゴ（ヤギの顔と ruminy）
│   │   ├── mascot.tsx                            # ヤギの絵（場面ごとのポーズ。docs/mascot.md）
│   │   ├── login-button.tsx
│   │   ├── dev-login-panel.tsx                          # 開発環境専用：ダミーアカウントの選択（ログイン画面）
│   │   ├── submit-button.tsx                            # 送信系ボタン共通コンポーネント（多重送信防止）
│   │   ├── rich-content.tsx                             # tiptap JSON 表示（読み取り専用）
│   │   ├── resizable-image-node.tsx                     # 画像リサイズ対応ノード
│   │   └── user-menu.tsx                                # DropdownMenu（ロール別表示）
│   └── teacher/
│       ├── note-template-editor.tsx                     # ノートのひな形の編集（画像の貼り付け・JSON の読み込み）
│       ├── contents-manager.tsx                         # 1科目分の単元・レッスン管理UI（単元は新しい順）
│       ├── subject-tabs.tsx                             # コンテンツ管理の科目タブ（＋科目追加）
│       ├── lesson-new-form.tsx
│       ├── lesson-edit-form.tsx                         # レッスンのタイトル・YouTube URL の編集
│       ├── quiz-existing.tsx
│       ├── quiz-form.tsx                                # 小テスト作成フォーム（JSONインポート対応）
│       ├── quiz-question-editor.tsx                     # 問題エディタ（tiptap・画像ペースト対応）
│       ├── quiz-analytics.tsx                           # 単元別ヒートマップ
│       ├── lesson-analytics.tsx                         # レッスン別：小テスト/コード/ノートのサブタブ切り替え
│       ├── lesson-code-cards.tsx                        # レッスン別「コード」タブ：生徒ごとのカード表示
│       ├── lesson-memo-cards.tsx                        # レッスン別「ノート」タブ：生徒ごとのカード表示
│       ├── analytics-tabs.tsx                           # 分析ページのタブ切り替えUI
│       ├── rate-bar.tsx                                 # 分析画面共通：正答率・得点率の横棒
│       ├── student-picker.tsx                           # 生徒別分析：検索付き生徒リスト
│       ├── students-table.tsx                           # 生徒一覧テーブル
│       ├── code-snippets-manager.tsx                     # コーディングプレイグラウンド管理（有効化・初期コードCRUD）
│       └── data-export.tsx                              # CSV エクスポートUI
├── lib/
│   ├── supabase/
│   │   ├── client.ts                                    # createBrowserClient
│   │   ├── server.ts                                    # createServerClient・getUser・getUserProfile（React.cache）
│   │   ├── middleware.ts                                # updateSession（getClaims による JWT 検証）
│   │   └── types.ts                                     # Supabase 自動生成型（supabase gen types の出力そのまま）
│   ├── api/
│   │   ├── auth.ts                                      # requireUser / requireTeacher（API Route 用認証ガード）
│   │   └── params.ts                                    # 学年・クラスのクエリ解析（API Route 用。不正なら 400）
│   ├── db/                                              # データアクセス層
│   │   ├── code-snippets.ts                             # 初期コードCRUD・並び替え・生徒の編集内容の保存
│   │   ├── contents.ts                                  # 科目・単元・レッスン
│   │   ├── memos.ts                                     # ノート（memos）の CRUD（生徒・教師向け）・件数集計
│   │   ├── maker.ts                                     # 自由制作の課題・下書き・提出・作品展
│   │   ├── memo-templates.ts                            # ノートのひな形の取得・保存・削除、ノートの内容の検証（大きさ・画像）
│   │   ├── quizzes.ts                                   # 小テスト・提出記録・分析・エクスポート集計
│   │   ├── review.ts                                    # AIで振り返る：本人の1単元分の学習データ
│   │   └── users.ts                                     # プロフィール・生徒一覧
│   ├── contents-order.ts                                # コンテンツ管理：単元を新しい順に並べる（純粋関数）
│   ├── dev-login.ts                                     # 開発環境専用：ダミーアカウントでのログインを有効にする条件
│   ├── python-sandbox.ts                                # Python の隔離実行（sandbox iframe 内の Worker）。プレイグラウンドと自由制作で共通
│   ├── maker-roster.ts                                  # 自由制作：提出状況の一覧の組み立て（純粋関数）
│   ├── maker-settings.ts                                # 自由制作：課題設定・クラスの扱い（純粋関数）
│   ├── review-prompt.ts                                 # AIで振り返る：プロンプトの組み立てと上限処理（純粋関数）
│   ├── student-dashboard.ts                             # 生徒の目次のバッジ・教員の生徒個人詳細の集計ロジック（純粋関数）
│   ├── student-number.ts                                # 学籍番号（GCNN 形式）の範囲算出・学年／クラスの取り出し
│   ├── rate-level.ts                                    # 分析画面共通：正答率の段階（40/70/90%）と色・表示形式
│   ├── hooks/
│   │   ├── use-code-block-state.ts                      # エディタのカーソル位置がコードブロックか・その言語を追うフック（ツールバー用）
│   │   └── use-lazy-fetch.ts                            # 必要になったときだけ取得し、同じ URL なら再取得しないフック
│   ├── run-timeout.ts                                   # コード実行の時間制限の既定値と時間切れの文言
│   ├── js-runner.ts                                     # サンドボックスiframeによる JavaScript 実行（時間制限の切り替え・停止）
│   ├── tiptap/
│   │   ├── note-extensions.ts                         # ノート・ひな形・小テストのエディタと表示（rich-content）で共通の拡張機能
│   │   └── resizable-image-extension.ts                 # 画像リサイズ拡張
│   ├── tiptap-utils.ts                                  # tiptap JSON ⇔ プレーンテキスト変換、画像の抽出と検証
│   ├── mascot-icon.tsx                                  # アイコン用にヤギの顔を切り出す（next/og）
│   └── utils.ts                                         # shadcn/ui ユーティリティ
└── proxy.ts                                             # Next.js のプロキシ（旧 middleware）。lib/supabase/middleware.ts の updateSession を呼ぶ
```

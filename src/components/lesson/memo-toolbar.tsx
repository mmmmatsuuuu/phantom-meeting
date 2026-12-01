"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { useState, useRef } from "react";
import { NOTE_TEXT_COLORS } from "@/lib/tiptap/note-colors";

type Props = {
  editor: Editor;
  codeBlockLang: string;
  isCodeBlockActive: boolean;
  /** ページをスクロールしてもヘッダーの下に貼り付いて追従させる（長いノートでも書式を変えやすくする） */
  sticky?: boolean;
};

type ToolbarButtonProps = {
  onClick: () => void;
  isActive?: boolean;
  title: string;
  children: React.ReactNode;
};

function ToolbarButton({ onClick, isActive, title, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      title={title}
      className={`px-2 py-0.5 rounded-sm border text-xs transition-colors ${
        isActive
          ? "bg-ink border-ink text-sheet"
          : "border-rule bg-sheet text-muted-foreground hover:text-foreground hover:border-ink"
      }`}
    >
      {children}
    </button>
  );
}

/** ボタンのまとまり。左に区切り線を引き、まとまりの途中では折り返さない（先頭のまとまりは線を出さない） */
function ToolbarGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex shrink-0 items-center gap-1 px-2 border-l border-rule-strong first:pl-0 first:border-l-0"
    >
      {children}
    </div>
  );
}

const TABLE_MAX = 6;

function TableGrid({ onSelect }: { onSelect: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState<{ rows: number; cols: number }>({ rows: 0, cols: 0 });

  return (
    <div className="p-2 bg-background border rounded-md shadow-md">
      <p className="text-xs text-muted-foreground mb-1.5 text-center">
        {hover.rows > 0 ? `${hover.rows} × ${hover.cols}` : "行 × 列を選択"}
      </p>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${TABLE_MAX}, 1fr)` }}>
        {Array.from({ length: TABLE_MAX * TABLE_MAX }, (_, i) => {
          const row = Math.floor(i / TABLE_MAX) + 1;
          const col = (i % TABLE_MAX) + 1;
          const active = row <= hover.rows && col <= hover.cols;
          return (
            <button
              key={i}
              type="button"
              className={`w-5 h-5 rounded-sm border transition-colors ${
                active ? "bg-primary border-primary" : "bg-muted/50 border-border hover:bg-muted"
              }`}
              onMouseEnter={() => setHover({ rows: row, cols: col })}
              onMouseLeave={() => setHover({ rows: 0, cols: 0 })}
              onClick={() => onSelect(row, col)}
            />
          );
        })}
      </div>
    </div>
  );
}

export default function MemoToolbar({ editor, codeBlockLang, isCodeBlockActive, sticky = false }: Props) {
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [showTableGrid, setShowTableGrid] = useState(false);
  const tableButtonRef = useRef<HTMLButtonElement>(null);

  // useEditor は既定では入力やカーソル移動のたびに描き直さないため、ボタンの押下状態だけを購読する。
  // 何も選ばずに太字や色を押したときは「次に入力する文字」に効く（ProseMirror の storedMarks）。
  // isActive / getAttributes は storedMarks も見るので、押した直後からボタンが押された表示になる
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      heading: e.isActive("heading", { level: 2 }),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      link: e.isActive("link"),
      table: e.isActive("table"),
      code: e.isActive("code"),
      codeBlock: e.isActive("codeBlock"),
      color: (e.getAttributes("textStyle").color as string | undefined) ?? null,
    }),
  });

  const handleSetLink = () => {
    if (!linkUrl) {
      editor.chain().focus().unsetLink().run();
    } else {
      editor.chain().focus().setLink({ href: linkUrl }).run();
    }
    setLinkUrl("");
    setShowLinkInput(false);
  };

  const handleInsertTable = (rows: number, cols: number) => {
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    setShowTableGrid(false);
  };

  const colorButtons = NOTE_TEXT_COLORS.map((color) => {
    const isCurrent = active.color === color.value;
    return (
      <ToolbarButton
        key={color.value}
        onClick={() =>
          isCurrent
            ? editor.chain().focus().unsetColor().run()
            : editor.chain().focus().setColor(color.value).run()
        }
        isActive={isCurrent}
        title={`文字を${color.label}にする`}
      >
        {/* 押されている間は反転表示になるので、色は付けずに読みやすさを優先する */}
        <span className="font-semibold" style={isCurrent ? undefined : { color: color.value }}>
          {color.label}
        </span>
      </ToolbarButton>
    );
  });

  // 役割ごとにまとまりを分け、まとまりの途中では折り返さない（幅が足りなければまとまり単位で次の行へ）。
  // 1 行目は文字に付けるもの（装飾・色）、2 行目は行やブロックに関わるもの（段落・挿入）。
  // 表の編集やリンクの入力など、状況によって出てくるものは最後の行にまとめ、上の 2 行の並びが動かないようにする
  return (
    // sticky のときはヘッダー（h-14、z-10）のすぐ下に止める。ヘッダーより下、エディタ本文より上に重ねる
    <div
      className={`flex flex-col gap-1 px-2 py-1.5 border-b border-rule bg-surface font-sans ${
        sticky ? "sticky top-14 z-[5]" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-y-1">
        <ToolbarGroup label="文字の装飾">
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBold().run()}
            isActive={active.bold}
            title="太字"
          >
            太字
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleItalic().run()}
            isActive={active.italic}
            title="斜体"
          >
            斜体
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleCode().run()}
            isActive={active.code}
            title="文中のコード（変数名や関数名など）"
          >
            コード
          </ToolbarButton>
        </ToolbarGroup>
        {/* 文字色。選んだ文字があればその色にし、なければ以降に入力する文字がその色になる。押されている色をもう一度押すと元に戻る */}
        <ToolbarGroup label="文字色">
          {colorButtons}
          <ToolbarButton
            onClick={() => editor.chain().focus().unsetColor().run()}
            title="文字色を元に戻す"
          >
            黒
          </ToolbarButton>
        </ToolbarGroup>
      </div>
      <div className="flex flex-wrap items-center gap-y-1">
        <ToolbarGroup label="段落">
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            isActive={active.heading}
            title="見出し"
          >
            見出し
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            isActive={active.bulletList}
            title="箇条書き"
          >
            箇条書き
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            isActive={active.orderedList}
            title="番号付きリスト"
          >
            番号付き
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            isActive={active.blockquote}
            title="引用（「考えてみよう」などの問いに使う）"
          >
            引用
          </ToolbarButton>
        </ToolbarGroup>
        <ToolbarGroup label="挿入">
          <ToolbarButton
            onClick={() => {
              setShowLinkInput((v) => !v);
              setShowTableGrid(false);
            }}
            isActive={active.link || showLinkInput}
            title="リンク"
          >
            リンク
          </ToolbarButton>
          <div className="relative">
            <button
              ref={tableButtonRef}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setShowTableGrid((v) => !v);
                setShowLinkInput(false);
              }}
              title="表を挿入"
              className={`px-2 py-0.5 rounded-sm border text-xs transition-colors ${
                active.table
                  ? "bg-ink border-ink text-sheet"
                  : "border-rule bg-sheet text-muted-foreground hover:text-foreground hover:border-ink"
              }`}
            >
              表
            </button>
            {showTableGrid && (
              <div className="absolute top-full left-0 z-50 mt-1">
                <TableGrid onSelect={handleInsertTable} />
              </div>
            )}
          </div>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            isActive={active.codeBlock}
            title="コードブロック"
          >
            コードブロック
          </ToolbarButton>
          {isCodeBlockActive && (
            <select
              value={codeBlockLang}
              onChange={(e) =>
                editor.chain().focus().updateAttributes("codeBlock", { language: e.target.value || null }).run()
              }
              aria-label="コードの言語"
              className="text-xs border border-rule rounded-sm px-1.5 py-0.5 bg-sheet text-foreground focus:outline-none focus:border-ink"
            >
              <option value="">自動検出</option>
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
              <option value="c">C言語</option>
              <option value="xml">HTML</option>
              <option value="css">CSS</option>
            </select>
          )}
        </ToolbarGroup>
      </div>
      {(showLinkInput || active.table) && (
        <div className="flex flex-wrap items-center gap-y-1">
          {showLinkInput && (
            <ToolbarGroup label="リンクの設定">
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSetLink();
                  if (e.key === "Escape") setShowLinkInput(false);
                }}
                placeholder="https://..."
                className="text-xs border rounded px-2 py-0.5 w-44 bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                autoFocus
              />
              <button
                type="button"
                onClick={handleSetLink}
                className="text-xs px-2 py-0.5 rounded bg-primary text-primary-foreground"
              >
                設定
              </button>
            </ToolbarGroup>
          )}
          {active.table && (
            <ToolbarGroup label="表の編集">
              <ToolbarButton onClick={() => editor.chain().focus().addRowAfter().run()} title="行を追加">
                行を追加
              </ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().addColumnAfter().run()} title="列を追加">
                列を追加
              </ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().deleteRow().run()} title="行を削除">
                行を削除
              </ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().deleteColumn().run()} title="列を削除">
                列を削除
              </ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().deleteTable().run()} title="表を削除">
                表を削除
              </ToolbarButton>
            </ToolbarGroup>
          )}
        </div>
      )}
    </div>
  );
}

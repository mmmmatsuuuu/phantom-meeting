import { timeoutMessage } from "@/lib/run-timeout";

type OutgoingMessage =
  | { type: "log"; text: string }
  | { type: "error"; text: string }
  | { type: "done" };

let counter = 0;

export type JavaScriptRun = {
  /** 実行結果。正常終了・エラー・停止・時間切れのいずれでも解決する（停止のときは error が null） */
  result: Promise<{ error: string | null }>;
  /** 実行を止める。iframe ごと破棄する */
  stop: () => void;
};

/**
 * サンドボックス化した iframe 内で任意の JavaScript を実行する。
 * console.log の出力・エラーは postMessage で親（このモジュール）に転送される。
 * input 用の window.prompt() は iframe の sandbox 属性に allow-modals を付与して許可する
 * （allow-same-origin は付与しないため、親ページの Cookie・DOM には到達できない）。
 * timeoutMs が null なら時間制限をかけない（停止ボタンで止める前提）。
 */
export function runJavaScriptCode(
  code: string,
  onOutput: (text: string) => void,
  options: { timeoutMs: number | null }
): JavaScriptRun {
  const id = `code-playground-run-${++counter}`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts allow-modals");
  iframe.style.display = "none";
  document.body.appendChild(iframe);

  let stop = () => {};
  const result = new Promise<{ error: string | null }>((resolve) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener("message", handleMessage);
      if (timeoutId) clearTimeout(timeoutId);
      iframe.remove();
    };

    const finish = (error: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ error });
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data as { id: string } & OutgoingMessage;
      if (!data || data.id !== id) return;

      if (data.type === "log") {
        onOutput(data.text + "\n");
      } else if (data.type === "error") {
        onOutput(data.text + "\n");
        finish(data.text);
      } else if (data.type === "done") {
        finish(null);
      }
    };
    window.addEventListener("message", handleMessage);

    const { timeoutMs } = options;
    const timeoutId =
      timeoutMs === null
        ? null
        : setTimeout(() => finish(timeoutMessage(timeoutMs)), timeoutMs);
    stop = () => finish(null);

    const escapedCode = JSON.stringify(code);
    const html = `<!doctype html><html><body><script>
      const id = ${JSON.stringify(id)};
      const send = (msg) => parent.postMessage(Object.assign({ id }, msg), "*");
      const format = (v) => (typeof v === "string" ? v : JSON.stringify(v));
      console.log = (...args) => send({ type: "log", text: args.map(format).join(" ") });
      console.error = (...args) => send({ type: "log", text: args.map(format).join(" ") });
      window.onerror = (message) => { send({ type: "error", text: String(message) }); return true; };
      try {
        (0, eval)(${escapedCode});
        send({ type: "done" });
      } catch (e) {
        send({ type: "error", text: e instanceof Error ? (e.name + ": " + e.message) : String(e) });
      }
    <\/script></body></html>`;

    iframe.srcdoc = html;
  });
  return { result, stop: () => stop() };
}

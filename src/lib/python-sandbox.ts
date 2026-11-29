import { version as pyodideVersion } from "pyodide/package.json";
import { DEFAULT_RUN_TIMEOUT_MS, timeoutMessage } from "@/lib/run-timeout";

const CDN_BASE = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/`;
const ASSET_FILES = ["pyodide.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];

// Cookie・DOM・通信に届かない環境で動かす（作品づくりでは他の生徒が書いたコードも実行するため）。
// - iframe の sandbox に allow-same-origin を付けず、サイトと別オリジンとして扱う
// - CSP で外部への通信を遮断する（pyodide.asm.mjs の読み込みのみ CDN を許可）
// - Worker で実行する。画面と別のスレッドなので、重い処理や無限ループの間も画面は固まらず、
//   iframe ごと捨てれば Worker も確実に止まる（Pyodide を画面と同じスレッドで動かすと、外から止める手段がない）
const SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
  "worker-src blob:",
  "connect-src blob:",
].join("; ");

// input() は def の中からも呼べるよう run_sync で同期的に待つ。
// 対応していないブラウザ（JSPI 非対応）では、トップレベルの input() を await に変換する
const PYTHON_BOOTSTRAP = `
import ast
import builtins
from pyodide.ffi import can_run_sync, run_sync

class __AwaitInput(ast.NodeTransformer):
    def visit_Call(self, node):
        self.generic_visit(node)
        if isinstance(node.func, ast.Name) and node.func.id == "input":
            return ast.copy_location(ast.Await(value=node), node)
        return node

if can_run_sync():
    builtins.input = lambda prompt="": run_sync(__request_input(str(prompt)))
    __source_to_run__ = __source__
else:
    async def __async_input(prompt=""):
        return await __request_input(str(prompt))
    builtins.input = __async_input
    __tree = __AwaitInput().visit(ast.parse(__source__))
    ast.fix_missing_locations(__tree)
    __source_to_run__ = ast.unparse(__tree)
`;

// Pyodide の読み込みは最初の実行のときだけ行い、以降の実行では使い回す（読み込みに数秒かかるため）。
// 実行ごとに空のグローバル辞書を用意し、前回の変数は引き継がない
const WORKER_SOURCE = `
let resolveInput = null;
let pyodideReady = null;

async function setup(message) {
  const urls = {};
  for (const [name, buffer] of Object.entries(message.assets)) {
    const type = name.endsWith(".wasm")
      ? "application/wasm"
      : name.endsWith(".js")
        ? "text/javascript"
        : "application/octet-stream";
    urls[name] = URL.createObjectURL(new Blob([buffer], { type }));
  }
  const originalFetch = self.fetch;
  self.fetch = (url, options) => {
    const name = String(url).split("/").pop();
    return urls[name]
      ? originalFetch(urls[name], options)
      : Promise.reject(new Error("このプログラムからは通信できません"));
  };
  importScripts(urls["pyodide.js"]);
  const pyodide = await loadPyodide({ indexURL: message.indexURL });
  pyodide.setStdout({ batched: (text) => postMessage({ type: "output", text: text + "\\n" }) });
  pyodide.setStderr({ batched: (text) => postMessage({ type: "output", text: text + "\\n" }) });
  return pyodide;
}

onmessage = async (event) => {
  const message = event.data;
  if (message.type === "input") {
    resolveInput?.(message.value);
    resolveInput = null;
    return;
  }
  if (message.type !== "run") return;
  let namespace = null;
  try {
    if (!pyodideReady) pyodideReady = setup(message);
    const pyodide = await pyodideReady;
    namespace = pyodide.runPython("{}");
    namespace.set("__source__", message.code);
    namespace.set("__request_input", (prompt) => new Promise((resolve) => {
      resolveInput = resolve;
      postMessage({ type: "input-request", prompt });
    }));
    await pyodide.runPythonAsync(message.bootstrap, { globals: namespace });
    const source = namespace.get("__source_to_run__");
    postMessage({ type: "started" });
    await pyodide.runPythonAsync(source, { globals: namespace });
    postMessage({ type: "done", error: null });
  } catch (error) {
    postMessage({ type: "done", error: error instanceof Error ? error.message : String(error) });
  } finally {
    namespace?.destroy();
  }
};
`;

/** sandbox 付き iframe の srcdoc を組み立てる。生徒のコードは埋め込まず postMessage で渡す */
export function buildSandboxHtml(): string {
  const workerSource = JSON.stringify(WORKER_SOURCE).replace(/</g, "\\u003c");
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}"><script>
const worker = new Worker(URL.createObjectURL(new Blob([${workerSource}], { type: "text/javascript" })));
worker.onmessage = (event) => parent.postMessage(event.data, "*");
worker.onerror = (event) => parent.postMessage({ type: "done", error: event.message }, "*");
onmessage = (event) => worker.postMessage(event.data);
parent.postMessage({ type: "ready" }, "*");
<\/script>`;
}

let assetsPromise: Promise<Record<string, ArrayBuffer>> | null = null;

// sandbox 内はオリジンが毎回変わりブラウザのキャッシュが効かないため、
// 通常のオリジンで取得（＝キャッシュ）した資材を iframe へ渡す
function loadAssets(): Promise<Record<string, ArrayBuffer>> {
  if (!assetsPromise) {
    assetsPromise = Promise.all(
      ASSET_FILES.map(async (name) => {
        const res = await fetch(CDN_BASE + name);
        if (!res.ok) throw new Error("Pythonの実行環境を読み込めませんでした");
        return [name, await res.arrayBuffer()] as const;
      })
    )
      .then((entries) => Object.fromEntries(entries))
      .catch((error) => {
        assetsPromise = null;
        throw error;
      });
  }
  return assetsPromise;
}

export type PythonRunHandlers = {
  /** Pyodide の読み込みが終わり、生徒のコードが動き始めた */
  onStarted: () => void;
  onOutput: (text: string) => void;
  onInputRequest: (prompt: string) => void;
  /** 正常終了・エラー・停止・時間切れのいずれでも 1 回だけ呼ばれる。停止のときは error が null */
  onFinish: (error: string | null) => void;
};

export type PythonRunOptions = {
  /** 時間制限（ミリ秒）。null なら制限しない（停止ボタンで止める前提） */
  timeoutMs: number | null;
};

export type PythonRun = {
  sendInput: (value: string) => void;
  /** 実行を止める。Worker は途中で止められないため、実行環境ごと破棄する */
  stop: () => void;
};

export type PythonSandbox = {
  /** 実行する。同時に実行できるのは 1 つだけ */
  run: (code: string, handlers: PythonRunHandlers, options: PythonRunOptions) => PythonRun;
  /** 破棄済みか。停止・時間切れ・読み込み失敗のあとは破棄されるので、次の実行では作り直す */
  isDisposed: () => boolean;
  dispose: () => void;
};

type ActiveRun = {
  handlers: PythonRunHandlers;
  timeoutMs: number | null;
  started: boolean;
  timeoutId: ReturnType<typeof setTimeout> | null;
};

/**
 * Python の隔離実行環境を作る。実行が終わっても環境は残り、次の実行で Pyodide を使い回す。
 * 停止・時間切れのときは実行環境ごと破棄する（以降の run はできない）。
 * input() の入力待ちの間は時間制限の計測を止める。
 */
export function createPythonSandbox(): PythonSandbox {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.style.display = "none";

  let ready = false;
  let disposed = false;
  let assetsSent = false;
  let current: ActiveRun | null = null;
  let postWhenReady: (() => void) | null = null;

  const clearRunTimeout = (run: ActiveRun) => {
    if (run.timeoutId) clearTimeout(run.timeoutId);
    run.timeoutId = null;
  };

  const finishCurrent = (error: string | null) => {
    const run = current;
    if (!run) return;
    current = null;
    clearRunTimeout(run);
    run.handlers.onFinish(error);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    postWhenReady = null;
    window.removeEventListener("message", handleMessage);
    iframe.remove();
    finishCurrent(null);
  };

  const startRunTimeout = (run: ActiveRun) => {
    clearRunTimeout(run);
    const { timeoutMs } = run;
    if (timeoutMs === null) return;
    run.timeoutId = setTimeout(() => {
      finishCurrent(timeoutMessage(timeoutMs));
      dispose();
    }, timeoutMs);
  };

  function handleMessage(event: MessageEvent) {
    if (event.source !== iframe.contentWindow) return;
    const message = event.data as {
      type: string;
      text?: string;
      prompt?: string;
      error?: string | null;
    };

    if (message.type === "ready") {
      ready = true;
      postWhenReady?.();
      postWhenReady = null;
      return;
    }

    const run = current;
    if (!run) return;
    if (message.type === "started") {
      run.started = true;
      run.handlers.onStarted();
      startRunTimeout(run);
    } else if (message.type === "output") {
      run.handlers.onOutput(message.text ?? "");
    } else if (message.type === "input-request") {
      clearRunTimeout(run);
      run.handlers.onInputRequest(message.prompt ?? "");
    } else if (message.type === "done") {
      // 生徒のコードが動き出す前に終わった＝Pyodide の読み込みに失敗した。次は作り直す
      const failedToSetup = !run.started;
      finishCurrent(message.error ?? null);
      if (failedToSetup) dispose();
    }
  }

  window.addEventListener("message", handleMessage);
  iframe.srcdoc = buildSandboxHtml();
  document.body.appendChild(iframe);

  const run = (code: string, handlers: PythonRunHandlers, options: PythonRunOptions): PythonRun => {
    if (disposed) throw new Error("破棄済みの実行環境では実行できません");
    if (current) throw new Error("前の実行が終わっていません");
    const activeRun: ActiveRun = {
      handlers,
      timeoutMs: options.timeoutMs,
      started: false,
      timeoutId: null,
    };
    current = activeRun;

    const post = () => {
      // Pyodide の資材（十数 MB）は最初の実行のときだけ渡す
      const assets = assetsSent ? Promise.resolve(null) : loadAssets();
      assets
        .then((loaded) => {
          if (current !== activeRun) return;
          assetsSent = true;
          iframe.contentWindow?.postMessage(
            { type: "run", code, assets: loaded, indexURL: CDN_BASE, bootstrap: PYTHON_BOOTSTRAP },
            "*"
          );
        })
        .catch((error: unknown) => {
          if (current !== activeRun) return;
          finishCurrent(error instanceof Error ? error.message : String(error));
          dispose();
        });
    };
    if (ready) post();
    else postWhenReady = post;

    return {
      sendInput: (value) => {
        if (current !== activeRun) return;
        startRunTimeout(activeRun);
        iframe.contentWindow?.postMessage({ type: "input", value }, "*");
      },
      stop: () => {
        if (current === activeRun) dispose();
      },
    };
  };

  return { run, isDisposed: () => disposed, dispose };
}

/**
 * 作品づくり用。他の生徒のコードを続けて動かすため、前の実行の影響が残らないよう毎回実行環境を作り直す。
 * 時間制限は常にかける
 */
export function runMakerPython(code: string, handlers: PythonRunHandlers): PythonRun {
  const sandbox = createPythonSandbox();
  return sandbox.run(
    code,
    {
      ...handlers,
      onFinish: (error) => {
        sandbox.dispose();
        handlers.onFinish(error);
      },
    },
    { timeoutMs: DEFAULT_RUN_TIMEOUT_MS }
  );
}

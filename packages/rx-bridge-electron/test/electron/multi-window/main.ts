import { app, BrowserWindow, ipcMain, session } from "electron";
import {
  BehaviorSubject,
  defer,
  finalize,
  Subject,
  type Observable,
} from "rxjs";
import { fileURLToPath } from "node:url";

import {
  type BridgeImpl,
  type Schema,
  type SchemasFor,
} from "@cp949/rx-bridge-electron/contract";
import {
  bindElectronBridge,
  broadcastEvent,
  createBridgeServer,
  currentValueSource,
  type BridgeDiagnostic,
} from "@cp949/rx-bridge-electron/main";

import type { LabBridge } from "./contract.js";

const string: Schema<string> = {
  parse(value) {
    if (typeof value !== "string") throw new TypeError("string required");
    return value;
  },
};

type UpstreamName = "status" | "notice" | "strict" | "lossy";
const upstream: Record<
  UpstreamName,
  { subscribe: number; unsubscribe: number }
> = {
  status: { subscribe: 0, unsubscribe: 0 },
  notice: { subscribe: 0, unsubscribe: 0 },
  strict: { subscribe: 0, unsubscribe: 0 },
  lossy: { subscribe: 0, unsubscribe: 0 },
};
function counted<T>(name: UpstreamName, source: Observable<T>): Observable<T> {
  return defer(() => {
    upstream[name].subscribe += 1;
    return source.pipe(
      finalize(() => {
        upstream[name].unsubscribe += 1;
      }),
    );
  });
}

const status = new BehaviorSubject("ready");
const subjects = {
  notice: new Subject<string>(),
  strict: new Subject<string>(),
  lossy: new Subject<string>(),
};
const holds = new Set<() => void>();
const diagnostics: BridgeDiagnostic[] = [];
type Role = "editor" | "viewer";
const windows = new Map<Role, BrowserWindow>();
const navigationBlockers = new Map<Role, (event: Electron.Event) => void>();
const navigationAttempts = new Map<Role, number>();
const windowDetach = new Map<Role, () => void>();

/** main frame 이동에서 Electron이 보낸 이벤트. 시험이 "그 사례가 실제로 일어났는가"를 확인한다(ADR 0019). */
export type NavigationRecord =
  | { readonly type: "did-start-navigation" }
  | { readonly type: "did-navigate" }
  | {
      readonly type: "did-fail-load";
      readonly errorCode: number;
      /** 콜백 시점의 main frame이 이 이벤트의 frame인지. adapter의 retire 조건과 같다. */
      readonly currentDocument: boolean;
    }
  | { readonly type: "did-stop-loading" }
  | { readonly type: "will-prevent-unload" }
  | { readonly type: "will-download" }
  | { readonly type: "render-process-gone" };
const navigationRecords = new Map<Role, NavigationRecord[]>();

function recordNavigation(role: Role, window: BrowserWindow): void {
  const contents = window.webContents;
  const records: NavigationRecord[] = [];
  navigationRecords.set(role, records);
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame) records.push({ type: "did-start-navigation" });
  });
  contents.on("did-navigate", () => records.push({ type: "did-navigate" }));
  contents.on(
    "did-fail-load",
    (_event, errorCode, _description, _url, isMainFrame, _pid, routingId) => {
      if (!isMainFrame) return;
      records.push({
        type: "did-fail-load",
        errorCode,
        currentDocument: contents.mainFrame.routingId === routingId,
      });
    },
  );
  contents.on("did-stop-loading", () =>
    records.push({ type: "did-stop-loading" }),
  );
  // handler가 `preventDefault`를 부르지 않으면 Renderer의 beforeunload 취소가 유지된다.
  contents.on("will-prevent-unload", () =>
    records.push({ type: "will-prevent-unload" }),
  );
  contents.on("render-process-gone", () =>
    records.push({ type: "render-process-gone" }),
  );
}
let bridgeHandle: { dispose(): void } | undefined;

const impl: BridgeImpl<LabBridge> = {
  lab: {
    rpc: {
      ping: (input) => `pong:${input}`,
      secure: (input) => `secure:${input}`,
      hold: (input, context) =>
        new Promise<string>((resolve, reject) => {
          const release = () => {
            holds.delete(release);
            resolve(`held:${input}`);
          };
          holds.add(release);
          context.signal.addEventListener("abort", () => {
            holds.delete(release);
            reject(new Error("aborted"));
          });
        }),
    },
    state: {
      status: currentValueSource(
        Object.assign(counted("status", status), {
          getValue: () => status.getValue(),
        }),
      ),
    },
    event: {
      notice: broadcastEvent(counted("notice", subjects.notice)),
      strict: broadcastEvent(counted("strict", subjects.strict), {
        buffer: { capacity: 4, overflow: "error" },
      }),
      lossy: broadcastEvent(counted("lossy", subjects.lossy), {
        buffer: { capacity: 4, overflow: "drop-oldest" },
      }),
    },
  },
};
const schemas = {
  lab: {
    rpc: {
      ping: { input: string, output: string },
      secure: { input: string, output: string },
      hold: { input: string, output: string },
    },
    state: { status: string },
    event: { notice: string, strict: string, lossy: string },
  },
} satisfies SchemasFor<LabBridge>;
const server = createBridgeServer(impl, {
  schemas,
  // viewer 창은 쓰기 성격의 RPC를 거부한다.
  authorize: (context, operation) =>
    context.windowRole === "editor" ||
    !["rpc:lab/secure", "rpc:lab/hold"].includes(operation.key),
  diagnostics: { record: (event) => diagnostics.push(event) },
});

// 테스트가 `app.evaluate`로 읽는 Main 관측·제어 지점.
const probe = {
  snapshot: () => server.getDiagnosticsSnapshot(),
  diagnostics: () => [...diagnostics],
  upstream: () => structuredClone(upstream),
  setStatus: (value: string) => status.next(value),
  emit: (name: keyof typeof subjects, values: readonly string[]) => {
    for (const value of values) subjects[name].next(value);
  },
  holds: () => holds.size,
  releaseHolds: () => {
    for (const release of [...holds]) release();
  },
  // `will-navigate`를 막아 "문서는 살아 있는데 navigation 이벤트만
  // 발생하는" case를 재현한다(ADR 0019). test 전용 — `electron-adapter.ts`는 이 스위치를 모른다.
  blockNavigation: (role: Role, enabled: boolean) => {
    const window = windows.get(role);
    if (window === undefined) return;
    if (enabled) {
      if (navigationBlockers.has(role)) return;
      const blocker = (event: Electron.Event) => {
        event.preventDefault();
        navigationAttempts.set(role, (navigationAttempts.get(role) ?? 0) + 1);
      };
      navigationBlockers.set(role, blocker);
      window.webContents.on("will-navigate", blocker);
    } else {
      const blocker = navigationBlockers.get(role);
      if (blocker === undefined) return;
      window.webContents.removeListener("will-navigate", blocker);
      navigationBlockers.delete(role);
    }
  },
  navigationAttempts: (role: Role) => navigationAttempts.get(role) ?? 0,
  // ADR 0020: 살아 있는 창을 detach하거나 서버 전체를 dispose했을 때 Renderer가
  // 스트림 종료 통지를 실제로 받는지 확인하는 acceptance 시나리오 전용 제어.
  detachWindow: (role: Role) => {
    windowDetach.get(role)?.();
    windowDetach.delete(role);
  },
  disposeServer: () => {
    bridgeHandle?.dispose();
  },
  navigationRecords: (role: Role) => [...(navigationRecords.get(role) ?? [])],
  /** 최초 `loadFile`의 기록을 지워 이후 이동만 남긴다. */
  clearNavigationRecords: (role: Role) => {
    navigationRecords.get(role)?.splice(0);
  },
};
Object.assign(globalThis, { __rxBridgeProbe: probe });
export type MultiWindowProbe = typeof probe;

async function start(): Promise<void> {
  await app.whenReady();
  const bridge = bindElectronBridge({
    ipcMain,
    server,
    namespace: "fixture",
    allowedOrigins: ["file://"],
  });
  bridgeHandle = bridge;
  const renderer =
    process.env.RX_BRIDGE_RENDERER ??
    fileURLToPath(new URL("./renderer.html", import.meta.url));
  // 다운로드는 바로 취소한다. 취소하지 않으면 저장 대화상자가 뜬다. 두 창은 session을 공유한다.
  session.defaultSession.on("will-download", (_event, item, contents) => {
    item.cancel();
    for (const [role, window] of windows) {
      if (window.webContents === contents)
        navigationRecords.get(role)?.push({ type: "will-download" });
    }
  });
  for (const role of ["editor", "viewer"] as const) {
    const window = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        preload:
          process.env.RX_BRIDGE_PRELOAD ??
          fileURLToPath(new URL("./preload.ts", import.meta.url)),
      },
    });
    windows.set(role, window);
    recordNavigation(role, window);
    windowDetach.set(role, bridge.attach(window.webContents, role));
    await window.loadFile(renderer, { query: { role } });
  }
  app.on("window-all-closed", () => bridge.dispose());
}

void start();

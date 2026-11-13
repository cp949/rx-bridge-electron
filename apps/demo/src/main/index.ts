// 데모 Main 진입점. `app://` 프로토콜을 등록하고 bridge를 묶은 뒤,
// 역할이 다른 창 두 개(main, monitor)를 연다.
import { app, BrowserWindow, net, protocol } from "electron";
import { relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createDemoComposition } from "./composition.js";
import { originOf } from "./origin.js";
import { bindElectronBridge } from "@cp949/rx-bridge-electron/main";

// 패키징된 앱은 `app://`로 Renderer를 로드한다. `app.whenReady()` 전에 등록해야 한다.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

// electron-vite dev server 주소. 개발 모드에서만 값이 있다.
const developmentUrl = process.env.ELECTRON_RENDERER_URL;

// 패키징된 Renderer 정적 파일 위치. `app://` 요청을 이 폴더 안으로 제한한다.
const rendererDirectory = fileURLToPath(
  new URL("../renderer/", import.meta.url),
);

/**
 * 창에 Renderer를 로드한다. 개발 모드는 dev server, 그 외는 `app://`를 쓴다.
 * Renderer는 `role` 쿼리로 자신이 어느 화면인지 판단한다.
 *
 * @param window Renderer를 로드할 창
 * @param role 창 역할(`main`은 제어, `monitor`는 읽기 전용)
 */
async function loadWindow(
  window: BrowserWindow,
  role: "main" | "monitor",
): Promise<void> {
  if (developmentUrl !== undefined) {
    const url = new URL(developmentUrl);
    url.searchParams.set("role", role);
    await window.loadURL(url.toString());
  } else {
    await window.loadURL(`app://./index.html?role=${role}`);
  }
}

/** 프로토콜·bridge·창을 초기화한다. 종료 시 bridge와 장치를 정리한다. */
async function start(): Promise<void> {
  await app.whenReady();

  // `app://` 요청을 `rendererDirectory` 아래 파일로 연결한다.
  protocol.handle("app", (request) => {
    const pathname = decodeURIComponent(new URL(request.url).pathname);
    const resource = pathname === "/" ? "index.html" : pathname.slice(1);
    const target = resolve(rendererDirectory, resource);
    // `..`로 Renderer 폴더 밖을 읽는 요청(path traversal)은 거부한다.
    if (relative(rendererDirectory, target).startsWith(".."))
      throw new Error("Untrusted app protocol path.");
    return net.fetch(pathToFileURL(target).toString());
  });

  // bridge 요청과 창 이동을 허용할 origin은 Renderer 하나뿐이다.
  const allowedOrigins = [
    developmentUrl === undefined ? "app://." : originOf(developmentUrl),
  ];
  const composition = createDemoComposition();
  const bridge = bindElectronBridge({
    server: composition.server,
    allowedOrigins,
  });

  // 역할별 창을 만들고 bridge에 연결한 뒤 Renderer를 로드한다.
  const createWindow = async (role: "main" | "monitor"): Promise<void> => {
    const window = new BrowserWindow({
      width: role === "main" ? 1100 : 460,
      height: role === "main" ? 900 : 740,
      title: role === "main" ? "Virtual Device Monitor" : "Device Monitor",
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        preload: fileURLToPath(
          new URL("../preload/index.cjs", import.meta.url),
        ),
      },
    });
    // 새 창 열기와 허용 origin 밖으로의 이동을 막는다.
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event, url) => {
      if (originOf(url) !== allowedOrigins[0]) event.preventDefault();
    });
    // 이 창의 `role`이 `authorize`의 `context.windowRole`이 된다.
    bridge.attach(window.webContents, role);
    await loadWindow(window, role);
  };
  await Promise.all([createWindow("main"), createWindow("monitor")]);

  app.once("before-quit", () => {
    bridge.dispose();
    composition.dispose();
  });
}

app.on("window-all-closed", () => app.quit());
void start();

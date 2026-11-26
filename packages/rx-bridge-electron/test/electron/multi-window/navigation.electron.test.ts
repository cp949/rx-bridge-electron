/**
 * ADR 0019의 이동 사례를 실제 Electron으로 확인한다.
 *
 * `test/main/electron-adapter.test.ts`는 가짜 이벤트로 adapter 판정만 본다.
 * 이 파일은 Electron이 그 판정의 전제대로 이벤트를 보내는지 본다.
 * 각 test는 해당 사례가 실제로 일어났음을 먼저 확인하고 bridge 상태를 본다.
 */
import type { Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";

import {
  bundleMultiWindowFixture,
  launch,
  windowFor,
  type ElectronApp,
} from "./harness.js";
import type { NavigationRecord } from "./main.js";

describe("Electron main frame navigation (ADR 0019)", () => {
  let fixture: Awaited<ReturnType<typeof bundleMultiWindowFixture>>;
  let app: ElectronApp | undefined;
  let server: Server;
  let origin: string;
  const requests: string[] = [];

  beforeAll(async () => {
    fixture = await bundleMultiWindowFixture(
      "rx-bridge-electron-multi-window-navigation",
    );
    server = createServer((request, response) => {
      requests.push(request.url ?? "");
      if (request.url === "/no-content") {
        response.writeHead(204).end();
      } else if (request.url === "/download") {
        response
          .writeHead(200, {
            "content-type": "application/octet-stream",
            "content-disposition": 'attachment; filename="file.bin"',
          })
          .end("data");
      } else {
        response
          .writeHead(200, { "content-type": "text/html" })
          .end("<!doctype html><title>other</title>");
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    requests.splice(0);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  /** editor 창을 띄워 State를 구독하고, 최초 로드의 이동 기록을 지운다. */
  async function openSubscribedEditor(): Promise<Page> {
    app = await launch(fixture);
    const editor = await windowFor(app, "editor");
    await windowFor(app, "viewer");
    await editor.evaluate(() =>
      globalThis.fixtureRenderer.subscribe("status", "state", "status"),
    );
    await expect
      .poll(() => received(editor, "status"))
      .toEqual({ values: ["ready"] });
    editorId = await app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find((window) =>
          window.webContents.getURL().includes("role=editor"),
        )!.webContents.id,
    );
    await app.evaluate(() =>
      globalThis.__rxBridgeProbe.clearNavigationRecords("editor"),
    );
    return editor;
  }

  function received(page: Page, tag: string) {
    return page.evaluate(
      (name) => globalThis.fixtureRenderer.received(name),
      tag,
    );
  }

  function records(): Promise<NavigationRecord[]> {
    return app!.evaluate(() =>
      globalThis.__rxBridgeProbe.navigationRecords("editor"),
    );
  }

  async function recordTypes(): Promise<string[]> {
    return (await records()).map((record) => record.type);
  }

  function sessionClosedCount(): Promise<number> {
    return app!.evaluate(
      () =>
        globalThis.__rxBridgeProbe
          .diagnostics()
          .filter((event) => event.type === "session-closed").length,
    );
  }

  /** 같은 문서가 RPC, 기존 구독, 새 구독을 계속 쓰고 retire된 세션이 없다. */
  async function expectSameDocumentAlive(editor: Page): Promise<void> {
    await expect(
      editor.evaluate(() => globalThis.fixtureRenderer.call("ping", "after")),
    ).resolves.toEqual({ ok: true, value: "pong:after" });
    await app!.evaluate(() => globalThis.__rxBridgeProbe.setStatus("busy"));
    await expect
      .poll(() => received(editor, "status"))
      .toEqual({ values: ["ready", "busy"] });
    await editor.evaluate(() =>
      globalThis.fixtureRenderer.subscribe("status2", "state", "status"),
    );
    await expect
      .poll(() => received(editor, "status2"))
      .toEqual({ values: ["busy"] });
    expect(await sessionClosedCount()).toBe(0);
    expect(await recordTypes()).not.toContain("did-navigate");
  }

  /** Renderer에서 이동을 시작한다. evaluate가 이동과 겹치지 않게 다음 task로 미룬다. */
  async function navigate(editor: Page, url: string): Promise<void> {
    await editor.evaluate((target) => {
      setTimeout(() => {
        location.href = target;
      });
    }, url);
  }

  /** Main에서 editor 창의 이동을 시작하고, 성공하면 `"loaded"`, 실패하면 오류 문구를 돌려준다. */
  function loadInEditor(url: string): Promise<string> {
    return app!.evaluate(async ({ BrowserWindow }, target) => {
      const editor = BrowserWindow.getAllWindows().find((window) =>
        window.webContents.getURL().includes("role=editor"),
      )!;
      return editor.webContents.loadURL(target).then(
        () => "loaded",
        (error: Error) => error.message,
      );
    }, url);
  }

  /** 방금 닫은 loopback port라 접속이 거부된다. */
  async function refusedUrl(): Promise<string> {
    const closed = createServer();
    await new Promise<void>((resolve) =>
      closed.listen(0, "127.0.0.1", resolve),
    );
    const { port } = closed.address() as AddressInfo;
    await new Promise((resolve) => closed.close(resolve));
    return `http://127.0.0.1:${port}/`;
  }

  // crash 뒤에는 URL로 창을 찾을 수 없어, 먼저 열린 editor의 id를 기억한다.
  let editorId: number;

  function inEditorContents(action: "crash" | "reload"): Promise<void> {
    return app!.evaluate(
      ({ webContents }, [id, name]) => {
        const contents = webContents.fromId(id)!;
        if (name === "crash") contents.forcefullyCrashRenderer();
        else contents.reload();
      },
      [editorId, action] as const,
    );
  }

  function runInEditor(script: string): Promise<unknown> {
    return app!.evaluate(
      ({ webContents }, [id, code]) =>
        webContents.fromId(id)!.executeJavaScript(code),
      [editorId, script] as const,
    );
  }

  test("keeps the bridge alive after a navigation answered with HTTP 204", async () => {
    const editor = await openSubscribedEditor();

    await navigate(editor, `${origin}/no-content`);
    await expect.poll(recordTypes).toContain("did-stop-loading");

    expect(requests).toContain("/no-content");
    await expectSameDocumentAlive(editor);
  });

  test("keeps the bridge alive after a navigation turns into a cancelled download", async () => {
    const editor = await openSubscribedEditor();

    await navigate(editor, `${origin}/download`);
    await expect.poll(recordTypes).toContain("will-download");
    await expect.poll(recordTypes).toContain("did-stop-loading");

    expect(requests).toContain("/download");
    await expectSameDocumentAlive(editor);
  });

  test("keeps the bridge alive after beforeunload cancels the navigation", async () => {
    const editor = await openSubscribedEditor();
    await editor.evaluate(() => {
      window.addEventListener("beforeunload", (event) => {
        event.preventDefault();
      });
    });
    // Chromium은 user gesture가 없는 문서의 beforeunload 취소를 무시한다.
    await editor.mouse.click(1, 1);

    try {
      // Renderer가 시작한 이동은 취소되면 `did-fail-load`가 오지 않는다. Main의 `loadURL`은
      // `ERR_ABORTED`를 남겨 adapter의 routingId 비교를 거친다.
      await expect(loadInEditor(`${origin}/page`)).resolves.toContain(
        "ERR_ABORTED",
      );
      await expect.poll(recordTypes).toContain("did-stop-loading");
      const observed = await records();
      expect(observed).toContainEqual({ type: "will-prevent-unload" });
      expect(observed).toContainEqual({
        type: "did-fail-load",
        errorCode: -3,
        currentDocument: false,
      });
      expect(requests).not.toContain("/page");

      await expectSameDocumentAlive(editor);
    } finally {
      // 남은 beforeunload listener는 `app.close()`의 창 닫기까지 취소한다. `destroy`는 건너뛴다.
      await app!.evaluate(({ BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) window.destroy();
      });
    }
  });

  /** editor의 옛 세션이 끝났고 그 구독의 upstream까지 해지됐다. viewer 세션은 남는다. */
  async function expectOldSessionRetired(): Promise<void> {
    await expect.poll(sessionClosedCount).toBe(1);
    await expect
      .poll(() => app!.evaluate(() => globalThis.__rxBridgeProbe.snapshot()))
      .toMatchObject({ sessions: 1, subscriptions: 0 });
    await expect(
      app!.evaluate(() => globalThis.__rxBridgeProbe.upstream().status),
    ).resolves.toEqual({ subscribe: 1, unsubscribe: 1 });
  }

  /** 시험이 시작하는 상태. 이동 전에 retire가 없어야 뒤의 `session-closed`가 이동 때문이다. */
  async function expectSubscribedSession(): Promise<void> {
    await expect(
      app!.evaluate(() => globalThis.__rxBridgeProbe.snapshot()),
    ).resolves.toMatchObject({ sessions: 2, subscriptions: 1 });
    expect(await sessionClosedCount()).toBe(0);
  }

  test("retires the session when the navigation ends in a connection-refused error page", async () => {
    const editor = await openSubscribedEditor();
    await expectSubscribedSession();

    await navigate(editor, await refusedUrl());
    await expect.poll(recordTypes).toContain("did-stop-loading");

    // `did-navigate` 없이 현재 문서의 `did-fail-load`만 온다. adapter의 보조 신호다.
    const observed = await records();
    expect(observed).toContainEqual({
      type: "did-fail-load",
      errorCode: -102,
      currentDocument: true,
    });
    expect(observed).not.toContainEqual({ type: "did-navigate" });
    await expectOldSessionRetired();
  });

  test("retires the session on a renderer crash and connects the reloaded document", async () => {
    await openSubscribedEditor();
    await expectSubscribedSession();

    await inEditorContents("crash");
    // core dump가 켜진 환경에서는 `render-process-gone`이 늦다. 기본 poll 한도 1초를 넘는다.
    // reload 뒤의 대기도 새 renderer process의 시작을 기다리므로 같은 한도를 쓴다.
    const processWait = { timeout: 20_000 };
    await expect
      .poll(recordTypes, processWait)
      .toContain("render-process-gone");

    // reload 전에 확인한다. reload의 `did-navigate`도 retire하므로 뒤에서 보면 구분되지 않는다.
    expect(await recordTypes()).not.toContain("did-navigate");
    await expectOldSessionRetired();

    await inEditorContents("reload");
    await expect.poll(recordTypes, processWait).toContain("did-navigate");
    // crash를 겪은 Playwright `Page`는 다시 쓸 수 없다. Main에서 새 문서를 실행한다.
    await expect
      .poll(
        () =>
          runInEditor(
            'globalThis.fixtureRenderer?.call("ping", "after-crash") ?? null',
          ),
        processWait,
      )
      .toEqual({ ok: true, value: "pong:after-crash" });
    await expect(
      app!.evaluate(() => globalThis.__rxBridgeProbe.snapshot()),
    ).resolves.toMatchObject({ sessions: 2 });
    expect(await sessionClosedCount()).toBe(1);
  }, 40_000);
});

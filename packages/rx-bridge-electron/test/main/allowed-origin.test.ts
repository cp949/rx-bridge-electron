// `allowedOriginOf`가 만드는 문자열과 adapter가 요청 frame에서 읽는 origin이
// 같은지 검증한다. README "allowedOrigins" 형식 표의 근거다.
import type { IpcMain, WebContents } from "electron";
import { describe, expect, test, vi } from "vitest";

import {
  allowedOriginOf,
  bindElectronBridge,
  createBridgeServer,
  ELECTRON_BRIDGE_CHANNELS,
  type BridgeDiagnostic,
} from "../../src/main/index.js";
import {
  createRendererApi,
  RemoteError,
  type BridgeTransport,
} from "../../src/renderer/index.js";
import { FakeIpcMain, FakeWebContents } from "./fake-ipc.js";

describe("allowedOriginOf", () => {
  test.each([
    ["file:///app/out/index.html", "file://"],
    ["http://localhost:5173/index.html?x=1#top", "http://localhost:5173"],
    ["https://example.com/a/b", "https://example.com"],
    ["app://./index.html", "app://."],
    ["app://trusted/index.html", "app://trusted"],
    ["loopback://test", "loopback://test"],
  ])("%s는 %s가 된다", (url, expected) => {
    expect(allowedOriginOf(url)).toBe(expected);
  });

  test("호스트가 다른 custom protocol은 서로 다른 origin이다", () => {
    expect(allowedOriginOf("app://evil/index.html")).not.toBe(
      allowedOriginOf("app://trusted/index.html"),
    );
  });

  test("URL이 아닌 문자열은 TypeError를 던진다", () => {
    expect(() => allowedOriginOf("not a url")).toThrow(TypeError);
  });
});

describe("allowedOriginOf와 adapter의 origin 판정", () => {
  /** frame URL이 `url`인 문서의 handshake 응답을 돌려준다. */
  async function handshakeFrom(url: string, allowedOrigins: string[]) {
    const ipcMain = new FakeIpcMain();
    const server = createBridgeServer({});
    const bridge = bindElectronBridge({
      ipcMain: ipcMain as unknown as IpcMain,
      server,
      namespace: "test",
      allowedOrigins,
    });
    const contents = new FakeWebContents(1, 10, url);
    bridge.attach(contents as unknown as WebContents, "main");
    const response = await ipcMain.handlers.get(
      ELECTRON_BRIDGE_CHANNELS("test").handshake,
    )!(
      { sender: contents, senderFrame: contents.mainFrame },
      { protocolVersion: 1, clientId: "client-1" },
    );
    bridge.dispose();
    return response as { readonly type?: string };
  }

  test.each([
    "file:///app/out/index.html",
    "http://localhost:5173/",
    "app://./index.html",
  ])("%s에서 온 요청은 allowedOriginOf로 만든 값을 허용한다", async (url) => {
    const response = await handshakeFrom(url, [allowedOriginOf(url)]);

    expect(response.type).not.toBe("error");
  });

  test("끝에 /가 붙은 origin은 일치하지 않아 거부된다", async () => {
    const response = await handshakeFrom("http://localhost:5173/", [
      "http://localhost:5173/",
    ]);

    expect(response.type).toBe("error");
  });
});

describe("allowedOrigins 불일치 증상", () => {
  test("Renderer는 INTERNAL만 받고 Main은 diagnostics sink에 origin-not-allowed를 남긴다", async () => {
    const ipcMain = new FakeIpcMain();
    const diagnostics = {
      record: vi.fn<(event: BridgeDiagnostic) => void>(),
    };
    const server = createBridgeServer({}, { diagnostics });
    const bridge = bindElectronBridge({
      ipcMain: ipcMain as unknown as IpcMain,
      server,
      namespace: "test",
      allowedOrigins: ["http://localhost:3000"],
    });
    const contents = new FakeWebContents(1, 10, "http://localhost:5173/");
    bridge.attach(contents as unknown as WebContents, "main");
    const handshake = ipcMain.handlers.get(
      ELECTRON_BRIDGE_CHANNELS("test").handshake,
    )!;
    // preload가 하는 일을 대신한다. Renderer의 connect()는 이 handshake 응답을 받는다.
    const transport = {
      connect: () =>
        handshake(
          { sender: contents, senderFrame: contents.mainFrame },
          { protocolVersion: 1, clientId: "client-1" },
        ),
    } as unknown as BridgeTransport;

    const failure = await createRendererApi({ transport }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(RemoteError);
    expect((failure as RemoteError).code).toBe("INTERNAL");
    expect(diagnostics.record).toHaveBeenCalledWith({
      type: "rejected",
      reason: "origin-not-allowed",
    });
    bridge.dispose();
  });
});

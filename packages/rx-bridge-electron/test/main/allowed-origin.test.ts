// `allowedOriginOf`가 만드는 문자열과 adapter가 요청 frame에서 읽는 origin이
// 같은지 검증한다. README "allowedOrigins" 형식 표의 근거다.
import type { IpcMain, WebContents } from "electron";
import { describe, expect, test } from "vitest";

import {
  allowedOriginOf,
  bindElectronBridge,
  createBridgeServer,
  ELECTRON_BRIDGE_CHANNELS,
} from "../../src/main/index.js";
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

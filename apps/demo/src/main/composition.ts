// 가상 장치·릴레이, bridge 구현, 스키마, 접근 정책을 한곳에서 조립한다.
import { createBridgeServer } from "@cp949/rx-bridge-electron/main";
import type { BridgeImpl } from "@cp949/rx-bridge-electron/contract";
import type { AppBridge } from "../bridge/contract.js";
import { errors, schemas } from "./schemas.js";
import { registerDevice } from "./register-device.js";
import { registerRelay } from "./register-relay.js";
import { createVirtualDevice } from "./virtual-device.js";
import { createVirtualRelay } from "./virtual-relay.js";

/**
 * 데모의 bridge server와 가상 장치·릴레이를 만든다.
 *
 * 접근 정책: `main` 창은 모든 작업을 허용하고, `monitor` 창은 RPC를 거부한 채
 * State·Event 구독만 허용한다.
 *
 * @returns bridge server와, server·장치·릴레이를 함께 정리하는 `dispose`
 */
export function createDemoComposition() {
  const device = createVirtualDevice();
  const relay = createVirtualRelay();
  const impl: BridgeImpl<AppBridge> = {
    device: registerDevice(device),
    relay: registerRelay(relay),
  };
  const server = createBridgeServer(impl, {
    schemas,
    errors,
    authorize: (context, operation) =>
      context.windowRole === "main" ||
      (context.windowRole === "monitor" && operation.category !== "rpc"),
  });
  return {
    server,
    // server를 먼저 정리한 뒤 장치와 릴레이의 stream을 종료한다.
    dispose() {
      server.dispose();
      device.dispose();
      relay.dispose();
    },
  };
}

// `VirtualRelay`를 relay 도메인 bridge 구현에 연결한다.
import {
  broadcastEvent,
  currentValueSource,
} from "@cp949/rx-bridge-electron/main";
import type { BridgeImpl } from "@cp949/rx-bridge-electron/contract";
import type { AppBridge } from "../bridge/contract.js";
import type { VirtualRelay } from "./virtual-relay.js";

/**
 * 릴레이의 메서드와 stream을 relay 도메인의 RPC·State·Event로 연결한다.
 *
 * @param relay 연결할 가상 릴레이
 * @returns `BridgeImpl<AppBridge>["relay"]` 구현
 */
export function registerRelay(
  relay: VirtualRelay,
): BridgeImpl<AppBridge>["relay"] {
  return {
    rpc: {
      turnOn: () => relay.turnOn(),
      turnOff: () => relay.turnOff(),
      simulateFault: () => relay.simulateFault(),
      reset: () => relay.reset(),
    },
    state: { status: currentValueSource(relay.status$) },
    event: {
      // 버퍼가 가득 차면 오래된 event부터 버린다.
      fault: broadcastEvent(relay.fault$, {
        buffer: { capacity: 20, overflow: "drop-oldest" },
      }),
    },
  };
}

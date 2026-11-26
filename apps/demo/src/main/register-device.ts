// `Device`를 device 도메인 bridge 구현에 연결한다.
import {
  broadcastEvent,
  currentValueSource,
} from "@cp949/rx-bridge-electron/main";
import type { BridgeImpl } from "@cp949/rx-bridge-electron/contract";
import type { AppBridge } from "../bridge/contract.js";
import type { Device } from "./virtual-device.js";

/**
 * 장치의 메서드와 stream을 device 도메인의 RPC·State·Event로 연결한다.
 *
 * @param device 연결할 가상 장치
 * @returns `BridgeImpl<AppBridge>["device"]` 구현
 */
export function registerDevice(
  device: Device,
): BridgeImpl<AppBridge>["device"] {
  return {
    rpc: {
      // 취소할 수 있는 작업은 요청의 `context.signal`을 장치에 넘긴다.
      connect: (_input, context) => device.connect(context.signal),
      disconnect: (_input, context) => device.disconnect(context.signal),
      send: (input, context) => device.send(input, context.signal),
      setRate: (input) => device.setRate(input),
      setSourceSampling: (input) => device.setSourceSampling(input),
      triggerError: () => {
        device.triggerError();
        return undefined;
      },
      simulateCableDisconnect: () => device.simulateCableDisconnect(),
    },
    state: {
      connection: currentValueSource(device.connection$),
      temperature: currentValueSource(device.temperature$),
      signalStrength: currentValueSource(device.signalStrength$),
      packetCount: currentValueSource(device.packetCount$),
      metrics: currentValueSource(device.metrics$),
    },
    event: {
      // data는 고속 stream이라 error보다 버퍼를 크게 두고, 가득 차면 오래된 event부터 버린다.
      data: broadcastEvent(device.data$, {
        buffer: { capacity: 100, overflow: "drop-oldest" },
      }),
      error: broadcastEvent(device.error$, {
        buffer: { capacity: 20, overflow: "drop-oldest" },
      }),
    },
  };
}

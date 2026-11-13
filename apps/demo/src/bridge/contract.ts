// 데모 앱 전체 계약. Main, Preload, Renderer가 같은 타입을 공유한다.
import type { DeviceBridge } from "./device-contract.js";
import type { RelayBridge } from "./relay-contract.js";

/** device와 relay 두 도메인을 합친 앱 전체 bridge 계약 */
export type AppBridge = DeviceBridge & RelayBridge;

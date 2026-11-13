export { bridgeError, type DomainError } from "./bridge-error.js";
export { createBridgeServer } from "./create-bridge-server.js";
export type { ImplServerOptions } from "./create-bridge-server.js";
export type {
  BridgeApi,
  BridgeImpl,
  ErrorsFor,
  SchemasFor,
} from "../contract/index.js";
export {
  allowedOriginOf,
  bindElectronBridge,
  DEFAULT_ELECTRON_BRIDGE_NAMESPACE,
  ELECTRON_BRIDGE_CHANNELS,
} from "./electron-adapter.js";
export type {
  BindElectronBridgeOptions,
  ElectronBridgeChannels,
} from "./electron-adapter.js";
export type { StreamBridgeServer } from "./create-bridge-server.js";
export { DEFAULT_PAYLOAD_LIMITS } from "./payload-limits.js";
export { DEFAULT_RESOURCE_LIMITS } from "./resource-limits.js";
export type { ResourceLimits } from "./resource-limits.js";
export { broadcastEvent, currentValueSource, scopedEvent } from "./sources.js";
export type {
  BroadcastEventSource,
  CurrentValueSource,
  EventSource,
  EventSourceBuffer,
  OverflowPolicy,
  ScopedEventSource,
} from "./sources.js";
export type {
  AttachedTarget,
  Authorize,
  BridgeContext,
  BridgeOperation,
  BridgeDiagnostic,
  DiagnosticsSink,
  DiagnosticsSnapshot,
  OperationCategory,
  RejectReason,
  SenderIdentity,
} from "./types.js";
export type { WireCancelRequest, WireRpcRequest } from "../protocol/index.js";

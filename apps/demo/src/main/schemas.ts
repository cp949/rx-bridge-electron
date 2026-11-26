// 경량 계약(ADR 0012): 도메인 스키마는 Main에만 두고 Renderer 번들에는
// 포함하지 않는다.
// `schemas`/`errors`는 각각 `satisfies SchemasFor<AppBridge>`/
// `satisfies ErrorsFor<AppBridge>`로 선언해 경로 오타와 스키마 출력 타입
// 불일치를 컴파일 에러로 잡는다(ADR 0012 "파일 분리" 패턴,
// `packages/rx-bridge-electron/test/main/impl-schemas-fixture.ts` 참고).
import { z } from "zod";
import type {
  ErrorsFor,
  Schema,
  SchemasFor,
} from "@cp949/rx-bridge-electron/contract";

import type { AppBridge } from "../bridge/contract.js";
import type {
  ConnectionState,
  DeviceError,
  DeviceMetrics,
  SendCommandInput,
  SendResult,
  SerialLine,
  SetRateInput,
  SetSourceSamplingInput,
} from "../bridge/device-contract.js";
import { rateValues, samplingValues } from "../bridge/device-options.js";
import type { RelayFault, RelayStatus } from "../bridge/relay-contract.js";

// 여러 스키마가 공유하는 기본 숫자 스키마
const nonNegativeIntegerSchema = z.int().nonnegative();
const numberValueSchema = z.number();

// 허용 값 목록은 Renderer의 `<select>`와 같은 `device-options.ts`에서 가져온다.
const rate = z.literal(
  rateValues,
  "Rate must be 10, 100, 1000, or 10000 messages per second.",
);
const sampling = z.literal(
  samplingValues,
  "Sampling must be 0, 10, or 100 milliseconds.",
);

const connectionStateObject = z.object({
  connected: z.boolean(),
  phase: z.enum(["connecting", "connected", "disconnected"]),
  reason: z.literal("cable-disconnected").optional(),
});
/**
 * 연결 상태 스키마. `connected`는 `phase === "connected"`와 같아야 하고,
 * `reason`은 `disconnected`일 때만 허용한다. 값이 없는 `reason` 키는 출력에서 뺀다.
 */
export const connectionState: Schema<ConnectionState> = connectionStateObject
  .refine(
    ({ connected, phase, reason }) =>
      connected === (phase === "connected") &&
      (reason === undefined || phase === "disconnected"),
    { error: "Expected a valid connection state." },
  )
  .transform(({ connected, phase, reason }) =>
    reason === undefined ? { connected, phase } : { connected, phase, reason },
  );

const deviceMetricsObject = z.object({
  targetPerSecond: nonNegativeIntegerSchema,
  sourceSamplingMs: nonNegativeIntegerSchema,
  generatedPerSecond: numberValueSchema,
  forwardedPerSecond: numberValueSchema,
  generatedTotal: nonNegativeIntegerSchema,
  forwardedTotal: nonNegativeIntegerSchema,
});
/** 측정값 스키마. 누적·목표 값은 0 이상의 정수, 초당 값은 숫자 */
export const deviceMetrics: Schema<DeviceMetrics> = deviceMetricsObject;

const serialLineObject = z.object({
  kind: z.enum(["rx", "tx", "system"]),
  text: z.string().refine((value) => value.length <= 256, {
    error: "Expected bounded serial line text.",
  }),
  at: numberValueSchema,
});
/** 시리얼 줄 스키마. `text`는 256자 이하로 제한한다. */
export const serialLine: Schema<SerialLine> = serialLineObject;

const deviceErrorObject = z.object({
  code: z.literal("DEVICE_TIMEOUT"),
  message: z.literal("Device response timeout"),
});
/** 장치 오류 event 스키마 */
export const deviceError: Schema<DeviceError> = deviceErrorObject;

const sendCommandInputObject = z.object({
  // 출력 가능한 ASCII(0x20~0x7e) 1~80자만 허용한다.
  command: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[\x20-\x7e]+$/),
});
/** `send` 입력 스키마 */
export const sendCommandInput: Schema<SendCommandInput> =
  sendCommandInputObject;

const sendResultObject = z.object({
  accepted: z.literal(true),
});
/** `send` 결과 스키마 */
export const sendResult: Schema<SendResult> = sendResultObject;

const setRateInputObject = z.object({
  messagesPerSecond: rate,
});
/** `setRate` 입력 스키마. 허용 값은 `rateValues`뿐이다. */
export const setRateInput: Schema<SetRateInput> = setRateInputObject;

const setSourceSamplingInputObject = z.object({
  milliseconds: sampling,
});
/** `setSourceSampling` 입력 스키마. 허용 값은 `samplingValues`뿐이다. */
export const setSourceSamplingInput: Schema<SetSourceSamplingInput> =
  setSourceSamplingInputObject;

/** 릴레이 상태 스키마. 통전과 고장이 동시에 true인 값은 거부한다. */
export const relayStatus: Schema<RelayStatus> = z
  .object({ energized: z.boolean(), faulted: z.boolean() })
  .refine(({ energized, faulted }) => !(energized && faulted), {
    error: "Expected a valid relay status.",
  });

/** 릴레이 고장 event 스키마 */
export const relayFault: Schema<RelayFault> = z.object({
  code: z.literal("RELAY_TRIPPED"),
  message: z.literal("Relay overload simulated."),
});

/**
 * RPC 입출력, State, Event의 스키마 map.
 * `triggerError`는 입력이 없고 반환값이 `undefined`라서 항목이 없다.
 */
export const schemas = {
  device: {
    rpc: {
      connect: { output: connectionState },
      disconnect: { output: connectionState },
      send: { input: sendCommandInput, output: sendResult },
      setRate: { input: setRateInput, output: deviceMetrics },
      setSourceSampling: {
        input: setSourceSamplingInput,
        output: deviceMetrics,
      },
      simulateCableDisconnect: { output: connectionState },
    },
    state: {
      connection: connectionState,
      temperature: numberValueSchema,
      signalStrength: numberValueSchema,
      packetCount: nonNegativeIntegerSchema,
      metrics: deviceMetrics,
    },
    event: {
      data: serialLine,
      error: deviceError,
    },
  },
  relay: {
    rpc: {
      turnOn: { output: relayStatus },
      turnOff: { output: relayStatus },
      simulateFault: { output: relayStatus },
      reset: { output: relayStatus },
    },
    state: { status: relayStatus },
    event: { fault: relayFault },
  },
} satisfies SchemasFor<AppBridge>;

/** 이 데모는 RPC가 던지는 값을 그대로 노출하는 도메인 에러 코드를 쓰지 않는다 — 전부 안전한 오류로 바뀐다. */
export const errors = {} satisfies ErrorsFor<AppBridge>;

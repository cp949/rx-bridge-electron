// 경량 계약(ADR 0012): device 도메인은 런타임 descriptor 없이 순수 TS
// 타입으로만 선언한다. 검증은 `src/main/schemas.ts`의 `schemas`/`errors` map이
// 맡는다.
//
// 값 타입은 `interface`가 아니라 `type` 별칭으로 선언한다 — `BridgeValue`의
// object 분기(`{ readonly [key: string]: BridgeValue }`)에 대입하려면 문자열
// 인덱스 시그니처가 필요한데, TS는 object literal 타입 별칭에는 이 시그니처를
// 암묵적으로 추론하지만 `interface`에는 추론하지 않는다(선언 합침 가능성
// 때문). `interface`로 선언하면 `Schema<T>`(`T extends BridgeValue`)와
// `BridgeImpl<AppBridge>`의 handler 반환 타입 양쪽에서 대입 실패로 컴파일
// 에러가 난다.
import type { RateValue, SamplingValue } from "./device-options.js";

/** 가상 장치의 연결 상태. `connected`는 `phase === "connected"`와 항상 같다. */
export type ConnectionState = {
  /** 연결 완료 여부 */
  readonly connected: boolean;

  /** 연결 단계 */
  readonly phase: "connecting" | "connected" | "disconnected";

  /** 연결이 끊긴 이유. `simulateCableDisconnect`로 끊겼을 때만 있고 `disconnected`에서만 쓴다. */
  readonly reason?: "cable-disconnected";
};

/** 메시지 생성·전달량 측정값. 초당 값은 연결(또는 설정 변경) 시점부터 센다. */
export type DeviceMetrics = {
  /** 목표 초당 생성 메시지 수 */
  readonly targetPerSecond: number;

  /** Main 측 샘플링 간격(ms). 0은 샘플링 없음 */
  readonly sourceSamplingMs: number;

  /** 측정 구간의 초당 실제 생성 수 */
  readonly generatedPerSecond: number;

  /** 측정 구간의 초당 bridge 전달 수(샘플링 뒤, IPC 앞) */
  readonly forwardedPerSecond: number;

  /** 누적 생성 수 */
  readonly generatedTotal: number;

  /** 누적 bridge 전달 수 */
  readonly forwardedTotal: number;
};

/** 시리얼 터미널에 표시하는 한 줄 */
export type SerialLine = {
  /** 줄 종류: 장치 수신(rx), 송신(tx), 시스템 응답(system) */
  readonly kind: "rx" | "tx" | "system";

  /** 줄 내용. 최대 256자 */
  readonly text: string;

  /** 생성 시각(epoch ms) */
  readonly at: number;
};

/** 장치 오류 event payload */
export type DeviceError = {
  readonly code: "DEVICE_TIMEOUT";
  readonly message: "Device response timeout";
};

/** `send` 입력 */
export type SendCommandInput = {
  /** 장치로 보낼 명령. 출력 가능한 ASCII 1~80자 */
  readonly command: string;
};

/** `send` 결과 */
export type SendResult = {
  readonly accepted: true;
};

/** `setRate` 입력 */
export type SetRateInput = {
  /** 초당 생성할 메시지 수 */
  readonly messagesPerSecond: RateValue;
};

/** `setSourceSampling` 입력 */
export type SetSourceSamplingInput = {
  /** 샘플링 간격(ms). 0은 샘플링 없음 */
  readonly milliseconds: SamplingValue;
};

/** device 도메인 계약: RPC 7개, State 5개, Event 2개 */
export type DeviceBridge = {
  device: {
    rpc: {
      connect(): ConnectionState;
      disconnect(): ConnectionState;
      send(input: SendCommandInput): SendResult;
      setRate(input: SetRateInput): DeviceMetrics;
      setSourceSampling(input: SetSourceSamplingInput): DeviceMetrics;
      triggerError(): undefined;
      simulateCableDisconnect(): ConnectionState;
    };
    state: {
      connection: ConnectionState;
      temperature: number;
      signalStrength: number;
      packetCount: number;
      metrics: DeviceMetrics;
    };
    event: {
      data: SerialLine;
      error: DeviceError;
    };
  };
};

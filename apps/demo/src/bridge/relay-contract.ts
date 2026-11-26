// 경량 계약(ADR 0012): relay 도메인도 순수 TS 타입으로만 선언한다. 검증은
// `src/main/schemas.ts`의 `schemas`/`errors` map이 맡는다. `interface`가
// 아니라 `type`으로 선언하는 이유는 `device-contract.ts` 상단 주석 참고.

/** 가상 릴레이 상태. `energized`와 `faulted`는 동시에 true일 수 없다. */
export type RelayStatus = {
  /** 통전(on) 여부 */
  readonly energized: boolean;

  /** 과부하 고장 상태 여부. true이면 `reset` 전에는 켤 수 없다. */
  readonly faulted: boolean;
};

/** 릴레이 고장 시 한 번 발행하는 event payload */
export type RelayFault = {
  readonly code: "RELAY_TRIPPED";
  readonly message: "Relay overload simulated.";
};

/** relay 도메인 계약: RPC 4개, State 1개, Event 1개 */
export type RelayBridge = {
  relay: {
    rpc: {
      turnOn(): RelayStatus;
      turnOff(): RelayStatus;
      simulateFault(): RelayStatus;
      reset(): RelayStatus;
    };
    state: { status: RelayStatus };
    event: { fault: RelayFault };
  };
};

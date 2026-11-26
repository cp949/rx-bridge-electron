// 상태 전이만 흉내 내는 가상 릴레이. 실제 하드웨어 입출력은 없다.
import { BehaviorSubject, Subject } from "rxjs";
import type { RelayFault, RelayStatus } from "../bridge/relay-contract.js";

/** on/off와 고장 상태를 가지는 가상 릴레이. 고장 상태에서는 `reset` 전까지 켤 수 없다. */
export class VirtualRelay {
  /** 현재 릴레이 상태. 구독 즉시 최신 값을 받는다. */
  readonly status$ = new BehaviorSubject<RelayStatus>({
    energized: false,
    faulted: false,
  });

  /** 고장 발생 event stream */
  readonly fault$ = new Subject<RelayFault>();

  /**
   * 릴레이를 켠다.
   *
   * @returns 변경된 상태
   * @throws 고장 상태이면 `reset` 전에는 켤 수 없어 `Error`를 던진다.
   */
  turnOn(): RelayStatus {
    if (this.status$.value.faulted)
      throw new Error("Relay fault requires reset.");
    const status = { energized: true, faulted: false };
    this.status$.next(status);
    return status;
  }

  /**
   * 릴레이를 끈다. 고장 여부는 그대로 둔다.
   *
   * @returns 변경된 상태
   */
  turnOff(): RelayStatus {
    const status = { ...this.status$.value, energized: false };
    this.status$.next(status);
    return status;
  }

  /**
   * 과부하 고장을 일으킨다. 전원을 끄고 고장 상태로 바꾼 뒤 fault event를 발행한다.
   *
   * @returns 변경된 상태
   */
  simulateFault(): RelayStatus {
    const status = { energized: false, faulted: true };
    this.status$.next(status);
    this.fault$.next({
      code: "RELAY_TRIPPED",
      message: "Relay overload simulated.",
    });
    return status;
  }

  /**
   * 고장 상태를 해제한다. 전원은 꺼진 채로 둔다.
   *
   * @returns 변경된 상태
   */
  reset(): RelayStatus {
    const status = { energized: false, faulted: false };
    this.status$.next(status);
    return status;
  }

  /** 모든 stream을 종료한다. */
  dispose(): void {
    this.status$.complete();
    this.fault$.complete();
  }
}

/**
 * 가상 릴레이를 만든다.
 *
 * @returns 꺼짐·정상 상태의 새 릴레이
 */
export function createVirtualRelay(): VirtualRelay {
  return new VirtualRelay();
}

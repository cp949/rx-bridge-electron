// 시리얼 장치를 흉내 내는 가상 장치. 연결·해제와 주기적 메시지 생성, 샘플링,
// 처리량 측정을 담당한다. 상태는 RxJS stream으로 노출하고 bridge 연결은
// `register-device.ts`가 맡는다.
import {
  BehaviorSubject,
  EMPTY,
  merge,
  Subject,
  distinctUntilChanged,
  sampleTime,
  share,
  switchMap,
  tap,
  type Observable,
} from "rxjs";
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

// 사유 없이 끊긴 상태. 여러 곳에서 같은 객체를 재사용한다.
const disconnected: ConnectionState = {
  connected: false,
  phase: "disconnected",
};

/** 작업이 취소됐음을 나타내는 `AbortError`를 만든다. */
function abortError(): DOMException {
  return new DOMException("Operation cancelled.", "AbortError");
}

/**
 * 지정한 시간만큼 기다린다. 요청 신호나 장치 수명 신호가 중단되면 `AbortError`로 거부한다.
 *
 * @param signal 요청 단위 취소 신호
 * @param lifetime 장치 수명 취소 신호. `dispose`가 중단한다.
 * @param milliseconds 기다릴 시간(ms)
 * @returns 시간이 지나면 resolve하는 Promise
 */
function waitFor(
  signal: AbortSignal,
  lifetime: AbortSignal,
  milliseconds: number,
): Promise<void> {
  if (signal.aborted || lifetime.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    // 어느 쪽으로 끝나든 남은 abort 리스너를 제거한다.
    const cleanup = () => {
      signal.removeEventListener("abort", cancel);
      lifetime.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      clearTimeout(timer);
      cleanup();
      reject(abortError());
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", cancel, { once: true });
    lifetime.addEventListener("abort", cancel, { once: true });
  });
}
/** bridge 구현(`register-device.ts`)이 의존하는 장치 인터페이스 */
export interface Device {
  /** 연결 상태. 구독 즉시 현재 값을 받는다. */
  readonly connection$: BehaviorSubject<ConnectionState>;

  /** 온도(°C) */
  readonly temperature$: BehaviorSubject<number>;

  /** 신호 세기(%) */
  readonly signalStrength$: BehaviorSubject<number>;

  /** 지금까지 생성한 패킷 수 */
  readonly packetCount$: BehaviorSubject<number>;

  /** 생성·전달량 측정값 */
  readonly metrics$: BehaviorSubject<DeviceMetrics>;

  /** 시리얼 줄 event stream */
  readonly data$: Observable<SerialLine>;

  /** 장치 오류 event stream */
  readonly error$: Observable<DeviceError>;

  /** 연결을 시도한다. 완료까지 약 100 ms 걸리며 `signal`로 취소할 수 있다. */
  connect(signal: AbortSignal): Promise<ConnectionState>;

  /** 연결을 끊는다. */
  disconnect(signal: AbortSignal): Promise<ConnectionState>;

  /** 연결된 상태에서 명령을 보낸다. 연결돼 있지 않으면 거부한다. */
  send(input: SendCommandInput, signal: AbortSignal): Promise<SendResult>;

  /** 초당 생성 수를 바꾸고 측정을 새로 시작한다. */
  setRate(input: SetRateInput): Promise<DeviceMetrics>;

  /** Main 측 샘플링 간격을 바꾸고 측정을 새로 시작한다. */
  setSourceSampling(input: SetSourceSamplingInput): Promise<DeviceMetrics>;

  /** `DEVICE_TIMEOUT` 오류 event를 한 번 발행한다. */
  triggerError(): void;

  /** 케이블이 뽑힌 것처럼 연결을 끊는다. `reason`이 `cable-disconnected`가 된다. */
  simulateCableDisconnect(): Promise<ConnectionState>;

  /** 타이머를 멈추고 모든 stream을 종료한다. */
  dispose(): void;
}

/**
 * 가상 시리얼 장치 구현.
 *
 * 연결되면 10 ms마다 목표 초당 생성 수에 맞춰 메시지를 만들고, 설정한 간격으로
 * 샘플링해 `data$`로 내보낸다.
 */
export class VirtualDevice implements Device {
  readonly connection$ = new BehaviorSubject<ConnectionState>(disconnected);
  readonly temperature$ = new BehaviorSubject(20);
  readonly signalStrength$ = new BehaviorSubject(80);
  readonly packetCount$ = new BehaviorSubject(0);
  readonly metrics$ = new BehaviorSubject<DeviceMetrics>({
    targetPerSecond: 10,
    sourceSamplingMs: 100,
    generatedPerSecond: 0,
    forwardedPerSecond: 0,
    generatedTotal: 0,
    forwardedTotal: 0,
  });
  /** 타이머가 만든 수신 메시지. 샘플링을 거치기 전의 원본이다. */
  readonly #rawRx$ = new Subject<SerialLine>();

  /** `send`가 만든 tx·system 줄. 샘플링 없이 바로 내보낸다. */
  readonly #directLines$ = new Subject<SerialLine>();
  readonly #errors$ = new Subject<DeviceError>();

  /** 현재 샘플링 간격(ms). 0이면 샘플링하지 않는다. */
  readonly #sampling$ = new BehaviorSubject(100);
  readonly error$ = this.#errors$.asObservable();

  /**
   * 연결된 동안에만 수신 메시지를 샘플링해 전달하고, 끊기면 EMPTY로 바꿔 흐름을 멈춘다.
   * 간격이 바뀌면 `switchMap`이 샘플러를 새로 만든다. `share()`로 구독자가 여럿이어도
   * 전달 횟수(`#recordForwarded`)는 한 번만 센다.
   */
  readonly data$ = merge(
    this.connection$.pipe(
      switchMap((connection) =>
        connection.connected
          ? this.#sampling$.pipe(
              distinctUntilChanged(),
              switchMap((milliseconds) =>
                milliseconds === 0
                  ? this.#rawRx$
                  : this.#rawRx$.pipe(sampleTime(milliseconds)),
              ),
              tap(() => this.#recordForwarded()),
            )
          : EMPTY,
      ),
    ),
    this.#directLines$,
  ).pipe(share());

  /** 메시지 생성 타이머. 연결 중에만 있다. */
  #timer: ReturnType<typeof setInterval> | undefined;

  /**
   * 연결·해제 요청의 세대 번호. 요청마다 올려, 대기 중이던 오래된 connect가
   * 나중에 끝나도 최신 상태를 덮어쓰지 못하게 한다.
   */
  #transition = 0;

  /** 현재 측정 구간의 시작 시각(epoch ms) */
  #startedAt = 0;

  /** 누적 생성 수와 bridge 전달 수 */
  #generated = 0;
  #forwarded = 0;

  /** 10 ms 틱마다 생성할 개수의 소수점 이하 잔여분. 다음 틱으로 넘긴다. */
  #fractionalPackets = 0;

  /** 측정 구간 시작 시점의 누적값. 초당 값 계산에서 뺀다. */
  #connectionGenerated = 0;
  #connectionForwarded = 0;
  #disposed = false;

  /** `dispose` 때 대기 중인 `connect`를 취소하는 수명 신호 */
  readonly #lifetime = new AbortController();

  /**
   * 연결 중(connecting) 상태를 거쳐 약 100 ms 뒤 연결 완료로 바꾼다.
   * 취소되거나 더 최신 요청이 있으면 그에 맞게 정리한다.
   */
  async connect(signal: AbortSignal): Promise<ConnectionState> {
    if (signal.aborted || this.#disposed) throw abortError();
    if (this.connection$.value.connected) return this.connection$.value;
    const transition = ++this.#transition;
    this.connection$.next({ connected: false, phase: "connecting" });
    try {
      await waitFor(signal, this.#lifetime.signal, 100);
    } catch (error) {
      // 내가 마지막 요청일 때만 끊김으로 되돌린다.
      if (transition === this.#transition) this.connection$.next(disconnected);
      throw error;
    }
    // 대기 중 disconnect 등 더 새로운 요청이 처리됐다면 그 결과를 그대로 따른다.
    if (transition !== this.#transition) return this.connection$.value;
    if (signal.aborted || this.#disposed) {
      this.connection$.next(disconnected);
      throw abortError();
    }
    // 새 연결 구간의 측정을 0부터 시작한다.
    this.#startedAt = Date.now();
    this.#connectionGenerated = this.#generated;
    this.#connectionForwarded = this.#forwarded;
    const connected: ConnectionState = { connected: true, phase: "connected" };
    this.connection$.next(connected);
    this.#start();
    return connected;
  }

  /** 연결을 끊고 진행 중인 connect를 무효화한다. */
  async disconnect(signal: AbortSignal): Promise<ConnectionState> {
    if (signal.aborted) throw abortError();
    ++this.#transition;
    this.#stop();
    this.connection$.next(disconnected);
    this.#publishMetrics();
    return disconnected;
  }

  /** 사용자가 끊은 것과 구분되도록 `reason: "cable-disconnected"`를 붙여 끊는다. */
  async simulateCableDisconnect(): Promise<ConnectionState> {
    ++this.#transition;
    this.#stop();
    const state: ConnectionState = {
      connected: false,
      phase: "disconnected",
      reason: "cable-disconnected",
    };
    this.connection$.next(state);
    this.#publishMetrics();
    return state;
  }

  /** 보낸 명령(tx)과 `OK <명령>` 응답(system)을 샘플링 없이 바로 내보낸다. */
  async send(
    input: SendCommandInput,
    signal: AbortSignal,
  ): Promise<SendResult> {
    if (signal.aborted) throw abortError();
    if (!this.connection$.value.connected)
      throw new Error("Device is disconnected.");
    this.#directLines$.next({
      kind: "tx",
      text: input.command,
      at: Date.now(),
    });
    this.#directLines$.next({
      kind: "system",
      text: `OK ${input.command}`,
      at: Date.now(),
    });
    return { accepted: true };
  }

  /** 목표 초당 생성 수를 바꾼다. 이전 설정의 누적이 섞이지 않도록 측정 구간을 먼저 초기화한다. */
  async setRate(input: SetRateInput): Promise<DeviceMetrics> {
    this.#resetMeasurement();
    this.metrics$.next({
      ...this.metrics$.value,
      targetPerSecond: input.messagesPerSecond,
    });
    return this.metrics$.value;
  }

  /** 샘플링 간격을 바꾼다. 측정 구간을 초기화하고 `data$`의 샘플러를 교체한다. */
  async setSourceSampling(
    input: SetSourceSamplingInput,
  ): Promise<DeviceMetrics> {
    this.#resetMeasurement();
    this.metrics$.next({
      ...this.metrics$.value,
      sourceSamplingMs: input.milliseconds,
    });
    this.#sampling$.next(input.milliseconds);
    return this.metrics$.value;
  }

  /** 오류 event 전달 경로를 확인하기 위한 가짜 타임아웃 오류를 발행한다. */
  triggerError(): void {
    this.#errors$.next({
      code: "DEVICE_TIMEOUT",
      message: "Device response timeout",
    });
  }

  /** 여러 번 호출해도 한 번만 정리한다. 대기 중인 connect를 취소하고 타이머를 멈춘 뒤 stream을 종료한다. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    ++this.#transition;
    this.#lifetime.abort();
    this.#stop();
    this.connection$.complete();
    this.temperature$.complete();
    this.signalStrength$.complete();
    this.packetCount$.complete();
    this.metrics$.complete();
    this.#rawRx$.complete();
    this.#directLines$.complete();
    this.#errors$.complete();
    this.#sampling$.complete();
  }

  /** 10 ms마다 메시지를 만들고 센서 값과 측정값을 갱신하는 타이머를 시작한다. */
  #start(): void {
    this.#stop();
    this.#timer = setInterval(() => {
      if (!this.connection$.value.connected) return;
      // 틱당 생성 수 = 초당 목표 / 100. 소수 부분은 잔여분에 쌓아 정수 개만 만든다.
      // 1e-9는 부동소수점 오차로 정수 경계에서 한 개가 밀리는 것을 막는다.
      this.#fractionalPackets += this.metrics$.value.targetPerSecond / 100;
      const count = Math.floor(this.#fractionalPackets + 1e-9);
      this.#fractionalPackets -= count;
      for (let index = 0; index < count; index++) {
        const packet = ++this.#generated;
        this.#rawRx$.next({ kind: "rx", text: `RX:${packet}`, at: Date.now() });
      }
      // 센서 값은 누적 생성 수에서 계산한 값이다(온도 20~29.9 °C, 신호 60~99 %).
      this.packetCount$.next(this.#generated);
      this.temperature$.next(20 + (this.#generated % 100) / 10);
      this.signalStrength$.next(60 + (this.#generated % 40));
      this.#publishMetrics();
    }, 10);
  }

  /** 타이머를 멈추고 측정값을 한 번 발행한다. 연결 중이 아니면 초당 값은 0이 된다. */
  #stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
    this.#publishMetrics();
  }

  /** bridge로 한 건 전달됐음을 센다. */
  #recordForwarded(): void {
    ++this.#forwarded;
    this.#publishMetrics();
  }

  /** 현재 누적값을 기준점으로 삼아 초당 값을 처음부터 다시 계산한다. */
  #resetMeasurement(): void {
    this.#startedAt = Date.now();
    this.#connectionGenerated = this.#generated;
    this.#connectionForwarded = this.#forwarded;
    this.#publishMetrics();
  }

  /**
   * 누적 수와 초당 값을 계산해 `metrics$`로 발행한다.
   * 초당 값 = 측정 구간의 증가량 × 1000 / 경과 ms. 연결 중이 아니면 0이다.
   */
  #publishMetrics(): void {
    // 0으로 나누지 않도록 경과 시간은 최소 1 ms로 한다.
    const elapsed = Math.max(1, Date.now() - this.#startedAt);
    const active = this.connection$.value.connected;
    this.metrics$.next({
      ...this.metrics$.value,
      generatedTotal: this.#generated,
      forwardedTotal: this.#forwarded,
      generatedPerSecond: active
        ? Math.round(
            ((this.#generated - this.#connectionGenerated) * 1000) / elapsed,
          )
        : 0,
      forwardedPerSecond: active
        ? Math.round(
            ((this.#forwarded - this.#connectionForwarded) * 1000) / elapsed,
          )
        : 0,
    });
  }
}

/**
 * 가상 장치를 만든다.
 *
 * @returns 연결 해제 상태의 새 장치
 */
export function createVirtualDevice(): VirtualDevice {
  return new VirtualDevice();
}

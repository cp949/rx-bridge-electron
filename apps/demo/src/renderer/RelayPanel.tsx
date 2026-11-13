// 가상 릴레이 상태 표시와 제어 패널. `readOnly`이면 제어 버튼 대신
// 권한 거부를 확인하는 버튼 하나만 보여 준다.
import { useEffect, useState } from "react";
import type { AppBridge } from "../bridge/contract.js";
import type { RelayStatus } from "../bridge/relay-contract.js";
import {
  RemoteError,
  type RendererApi,
} from "@cp949/rx-bridge-electron/renderer";
import { useRemoteState } from "./use-remote-state.js";

/** `RelayPanel` props */
interface Props {
  /** bridge Renderer API */
  readonly api: RendererApi<AppBridge>;

  /** true이면 제어 RPC를 거부당하는 monitor 창용 화면으로 그린다. */
  readonly readOnly?: boolean;
}

/**
 * 릴레이 상태를 화면에 보일 문구로 바꾼다.
 *
 * @param status 현재 릴레이 상태. 아직 값이 없으면 `undefined`
 * @param fallback 값이 없을 때 대신 보일 문구(구독 상태 이름)
 * @returns `faulted`, `on`, `off` 중 하나 또는 `fallback`
 */
function label(status: RelayStatus | undefined, fallback: string): string {
  if (status === undefined) return fallback;
  if (status.faulted) return "faulted";
  return status.energized ? "on" : "off";
}

/**
 * 오류를 화면에 보일 문자열로 바꾼다. bridge 오류는 `code: message` 형식을 쓴다.
 *
 * @param error 잡은 오류 값
 * @returns 표시용 문자열
 */
function errorText(error: unknown): string {
  return error instanceof RemoteError
    ? `${error.code}: ${error.message}`
    : String(error);
}

/** 릴레이 상태, 최근 고장, 제어 버튼을 보여 주는 패널 */
export function RelayPanel({ api, readOnly = false }: Props) {
  const snapshot = useRemoteState(api.relay.state.status);

  // 값이 있는 스냅샷(current, stale)에서만 상태를 꺼낸다.
  const status =
    snapshot.status === "current" || snapshot.status === "stale"
      ? snapshot.value
      : undefined;
  const [fault, setFault] = useState("");
  const [faultStreamError, setFaultStreamError] = useState("");
  const [operationError, setOperationError] = useState("");

  // fault event를 구독한다. `api`가 바뀌거나 언마운트되면 구독을 해제한다.
  useEffect(() => {
    const subscription = api.relay.event.fault.subscribe({
      next: (value) => setFault(`${value.code}: ${value.message}`),
      error: (error: unknown) => setFaultStreamError(errorText(error)),
    });
    return () => subscription.unsubscribe();
  }, [api]);

  // 릴레이 RPC는 즉시 끝나므로 `signal` 없이 호출하고, 실패하면 오류 문구만 표시한다.
  const run = async (call: () => Promise<unknown>) => {
    setOperationError("");
    try {
      await call();
    } catch (error) {
      setOperationError(errorText(error));
    }
  };

  return (
    <section aria-label="virtual relay" className="card">
      <p className="eyebrow">Virtual relay · RLY-01</p>
      <h2>Relay: {label(status, snapshot.status)}</h2>
      {snapshot.status === "stale" && <p>Relay subscription stale</p>}
      {/* monitor 창은 RPC가 거부되는지 확인하는 버튼만 둔다. */}
      {readOnly ? (
        <button onClick={() => void run(() => api.relay.rpc.turnOff())}>
          Try Relay Off
        </button>
      ) : (
        <div className="button-row">
          <button onClick={() => void run(() => api.relay.rpc.turnOn())}>
            Relay On
          </button>
          <button onClick={() => void run(() => api.relay.rpc.turnOff())}>
            Relay Off
          </button>
          <button onClick={() => void run(() => api.relay.rpc.simulateFault())}>
            Simulate Relay Fault
          </button>
          <button onClick={() => void run(() => api.relay.rpc.reset())}>
            Reset Relay
          </button>
        </div>
      )}
      {fault && <p>Latest relay fault: {fault}</p>}
      {faultStreamError && <p>Relay fault stream ended: {faultStreamError}</p>}
      {operationError && <p role="alert">{operationError}</p>}
    </section>
  );
}

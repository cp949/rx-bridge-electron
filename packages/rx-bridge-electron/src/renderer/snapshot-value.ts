import type { RemoteStateSnapshot } from "../contract/index.js";

/**
 * snapshot에서 값을 꺼낸다. `status`가 `current`나 `stale`이면 `value`를,
 * `uninitialized`나 `connecting`이면 `undefined`를 돌려준다.
 *
 * `undefined`도 State의 유효한 값이므로 반환된 `undefined`만으로는 "값 없음"과
 * "값이 `undefined`"를 구분할 수 없다. State 타입 `T`에 `undefined`가 들어 있으면
 * `snapshot.status`로 직접 판별한다. `null`은 값이 있는 경우이므로 `??`가 아니라
 * `=== undefined`로 비교한다.
 *
 * `RemoteStateSnapshot`은 바뀌지 않는 독립 함수다(ADR 0028, ADR 0024).
 *
 * @param snapshot `RemoteState.snapshot` 또는 `snapshotStore().getSnapshot()`이 돌려준 값
 * @returns 값이 있으면 그 값, 아직 없으면 `undefined`
 */
export function snapshotValue<T>(
  snapshot: RemoteStateSnapshot<T>,
): T | undefined {
  return snapshot.status === "current" || snapshot.status === "stale"
    ? snapshot.value
    : undefined;
}

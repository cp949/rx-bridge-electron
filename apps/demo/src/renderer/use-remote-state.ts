import { useSyncExternalStore } from "react";

import {
  snapshotStore,
  type RemoteState,
  type RemoteStateSnapshot,
} from "@cp949/rx-bridge-electron/renderer";

/**
 * bridge State를 React 외부 store로 연결하는 훅. State가 바뀌면 컴포넌트가 다시 렌더링된다.
 *
 * @param state 구독할 `api.<domain>.state.<name>`
 * @returns 현재 스냅샷. `status`가 `current`나 `stale`이면 `value`가 있다.
 */
export function useRemoteState<T>(
  state: RemoteState<T>,
): RemoteStateSnapshot<T> {
  const store = snapshotStore(state);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

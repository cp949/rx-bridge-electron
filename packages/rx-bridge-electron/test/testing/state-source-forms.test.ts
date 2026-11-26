// State source로 쓸 수 있는 형태를 loopback transport로 검증한다(README "impl과 authorize" 표의 근거).
// 감싸지 않은 `BehaviorSubject`가 그대로 동작하는지, `currentValueSource`가 더하는 보장이
// 구독 시 현재값을 내지 않는 source에서만 차이를 만드는지 확인한다.
import { BehaviorSubject, Observable, Subject, firstValueFrom } from "rxjs";
import { describe, expect, test } from "vitest";

import type { BridgeImpl } from "../../src/contract/index.js";
import {
  createBridgeServer,
  currentValueSource,
  type CurrentValueSource,
} from "../../src/main/index.js";
import { createRendererApi } from "../../src/renderer/index.js";
import { createLoopbackTransport } from "../../src/testing/index.js";

type CountState = { readonly value: number };
type AppBridge = { device: { state: { count: CountState } } };

/** source를 State로 등록한 서버와 Renderer API를 만든다. */
async function connect(source: CurrentValueSource<CountState>) {
  const impl: BridgeImpl<AppBridge> = { device: { state: { count: source } } };
  const server = createBridgeServer(impl);
  const transport = createLoopbackTransport(server);
  const api = await createRendererApi<AppBridge>({ transport });
  return {
    api,
    dispose: () => {
      api.dispose();
      transport.dispose();
      server.dispose();
    },
  };
}

/** 구독 시 현재값을 내지 않고 `getValue()`만 가진 Observable. `BehaviorSubject`와 다른 형태다. */
function silentSource(initial: CountState) {
  const changes = new Subject<CountState>();
  let current = initial;
  const source = Object.assign(
    new Observable<CountState>((subscriber) => changes.subscribe(subscriber)),
    { getValue: () => current },
  );
  return {
    source,
    set(next: CountState) {
      current = next;
      changes.next(next);
    },
  };
}

/** 이벤트 루프를 한 번 비워 전달이 일어날 시간을 준다. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("State source 형태", () => {
  test("감싸지 않은 BehaviorSubject를 등록하면 구독 즉시 현재값을 받고 이후 값도 받는다", async () => {
    const subject = new BehaviorSubject<CountState>({ value: 1 });
    const { api, dispose } = await connect(subject);
    try {
      await expect(firstValueFrom(api.device.state.count)).resolves.toEqual({
        value: 1,
      });

      const received: CountState[] = [];
      const subscription = api.device.state.count.subscribe((value) =>
        received.push(value),
      );
      await settle();
      subject.next({ value: 2 });
      await settle();
      subscription.unsubscribe();

      expect(received).toEqual([{ value: 1 }, { value: 2 }]);
    } finally {
      dispose();
    }
  });

  test("감싸지 않은 BehaviorSubject의 첫 값이 중복되지 않는다", async () => {
    const subject = new BehaviorSubject<CountState>({ value: 1 });
    const { api, dispose } = await connect(subject);
    try {
      const received: CountState[] = [];
      const subscription = api.device.state.count.subscribe((value) =>
        received.push(value),
      );
      await settle();
      subscription.unsubscribe();

      expect(received).toEqual([{ value: 1 }]);
    } finally {
      dispose();
    }
  });

  test("currentValueSource로 감싼 BehaviorSubject도 같은 값을 받는다", async () => {
    const subject = new BehaviorSubject<CountState>({ value: 1 });
    const { api, dispose } = await connect(currentValueSource(subject));
    try {
      await expect(firstValueFrom(api.device.state.count)).resolves.toEqual({
        value: 1,
      });
    } finally {
      dispose();
    }
  });

  test("구독 시 현재값을 내지 않는 source는 감싸지 않으면 첫 변경까지 값을 받지 못한다", async () => {
    const { source, set } = silentSource({ value: 1 });
    const { api, dispose } = await connect(source);
    try {
      const subscription = api.device.state.count.subscribe();
      await settle();
      expect(api.device.state.count.snapshot.status).toBe("connecting");

      set({ value: 2 });
      await settle();
      expect(api.device.state.count.snapshot).toMatchObject({
        status: "current",
        value: { value: 2 },
      });
      subscription.unsubscribe();
    } finally {
      dispose();
    }
  });

  test("구독 시 현재값을 내지 않는 source도 currentValueSource로 감싸면 구독 즉시 현재값을 받는다", async () => {
    const { source } = silentSource({ value: 1 });
    const { api, dispose } = await connect(currentValueSource(source));
    try {
      await expect(firstValueFrom(api.device.state.count)).resolves.toEqual({
        value: 1,
      });
    } finally {
      dispose();
    }
  });
});

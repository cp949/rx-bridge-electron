// `snapshotValue`가 상태별로 값을 꺼내는지, `undefined`·`null` 값과 "값 없음"의
// 구분 한계를 문서와 같게 지키는지 검증한다.
import { describe, expect, expectTypeOf, test } from "vitest";

import {
  snapshotValue,
  type RemoteStateSnapshot,
} from "../../src/renderer/index.js";

describe("snapshotValue", () => {
  test("uninitialized와 connecting은 undefined를 돌려준다", () => {
    const uninitialized: RemoteStateSnapshot<number> = {
      status: "uninitialized",
      active: false,
    };
    const connecting: RemoteStateSnapshot<number> = {
      status: "connecting",
      active: true,
    };

    expect(snapshotValue(uninitialized)).toBeUndefined();
    expect(snapshotValue(connecting)).toBeUndefined();
  });

  test("current와 stale은 value를 그대로 돌려준다", () => {
    const value = { connected: true };
    const current: RemoteStateSnapshot<typeof value> = {
      status: "current",
      active: true,
      value,
    };
    const stale: RemoteStateSnapshot<typeof value> = {
      status: "stale",
      active: false,
      value,
    };

    expect(snapshotValue(current)).toBe(value);
    expect(snapshotValue(stale)).toBe(value);
  });

  test("falsy 값(0, 빈 문자열, false, null)도 값으로 돌려준다", () => {
    const of = <T>(value: T): RemoteStateSnapshot<T> => ({
      status: "current",
      active: true,
      value,
    });

    expect(snapshotValue(of(0))).toBe(0);
    expect(snapshotValue(of(""))).toBe("");
    expect(snapshotValue(of(false))).toBe(false);
    expect(snapshotValue(of(null))).toBeNull();
  });

  test("값이 undefined인 current는 값 없음과 같은 undefined가 되므로 status로 구분해야 한다", () => {
    const current: RemoteStateSnapshot<string | undefined> = {
      status: "current",
      active: true,
      value: undefined,
    };
    const connecting: RemoteStateSnapshot<string | undefined> = {
      status: "connecting",
      active: true,
    };

    expect(snapshotValue(current)).toBeUndefined();
    expect(snapshotValue(connecting)).toBeUndefined();
    expect(current.status).not.toBe(connecting.status);
  });

  test("반환 타입은 T | undefined다", () => {
    // 선언 시점의 좁힘을 피하려고 함수 매개변수 타입으로 검사한다.
    const read = (snapshot: RemoteStateSnapshot<{ readonly n: number }>) =>
      snapshotValue(snapshot);

    expectTypeOf(read).returns.toEqualTypeOf<
      { readonly n: number } | undefined
    >();
  });
});

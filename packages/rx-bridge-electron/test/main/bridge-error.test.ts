// `bridgeError`가 만드는 값의 형태와, 실제 server·Renderer를 거친 결과를 검증한다.
// 허용 코드는 그대로 전달되고, 선언하지 않은 코드와 값 규칙을 어긴 details는
// `INTERNAL`이 되는 것이 README "허용 에러 코드" 절의 근거다.
import { describe, expect, test } from "vitest";

import type { BridgeImpl, ErrorsFor } from "../../src/contract/index.js";
import { bridgeError, createBridgeServer } from "../../src/main/index.js";
import { createRendererApi, RemoteError } from "../../src/renderer/index.js";
import { createLoopbackTransport } from "../../src/testing/index.js";

describe("bridgeError 값", () => {
  test("Error이며 code와 message를 가진다", () => {
    const error = bridgeError("DEVICE_TIMEOUT", "Device response timeout");

    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("DEVICE_TIMEOUT");
    expect(error.message).toBe("Device response timeout");
    expect("details" in error).toBe(false);
  });

  test("details에 undefined를 명시해도 details 속성을 만들지 않는다", () => {
    const error = bridgeError("BUSY", "Busy", undefined);

    expect("details" in error).toBe(false);
  });

  test("details에 null을 주면 null 그대로 싣는다", () => {
    const error = bridgeError("BUSY", "Busy", null);

    expect("details" in error).toBe(true);
    expect(error.details).toBeNull();
  });

  test("details를 검사하지 않고 그대로 싣는다", () => {
    const details = { retryAfterMs: 500 };

    expect(bridgeError("BUSY", "Busy", details).details).toBe(details);
  });
});

type AppBridge = {
  device: {
    rpc: {
      timeout(): void;
      undeclared(): void;
      withDetails(): void;
      badDetails(): void;
      nullDetails(): void;
    };
  };
};

const errors = {
  device: {
    rpc: {
      timeout: ["DEVICE_TIMEOUT"],
      undeclared: ["DEVICE_TIMEOUT"],
      withDetails: ["BUSY"],
      badDetails: ["BUSY"],
      nullDetails: ["BUSY"],
    },
  },
} satisfies ErrorsFor<AppBridge>;

const impl: BridgeImpl<AppBridge> = {
  device: {
    rpc: {
      timeout: () => {
        throw bridgeError("DEVICE_TIMEOUT", "Device response timeout");
      },
      undeclared: () => {
        throw bridgeError("NOT_DECLARED", "Not declared for this RPC");
      },
      withDetails: () => {
        throw bridgeError("BUSY", "Busy", { retryAfterMs: 500 });
      },
      nullDetails: () => {
        throw bridgeError("BUSY", "Busy", null);
      },
      badDetails: () => {
        // 함수는 값 규칙을 어기므로 serializer가 INTERNAL로 바꾼다.
        throw bridgeError("BUSY", "Busy", (() => 1) as never);
      },
    },
  },
};

/** server와 Renderer API를 loopback으로 연결해 RPC 오류를 받는다. */
async function failureOf(call: keyof AppBridge["device"]["rpc"]) {
  const server = createBridgeServer(impl, { errors });
  const transport = createLoopbackTransport(server);
  const api = await createRendererApi<AppBridge>({ transport });
  try {
    return (await api.device.rpc[call]().catch(
      (error: unknown) => error,
    )) as RemoteError;
  } finally {
    api.dispose();
    transport.dispose();
    server.dispose();
  }
}

describe("bridgeError와 options.errors", () => {
  test("선언한 코드는 Renderer에 code와 message 그대로 도착한다", async () => {
    const failure = await failureOf("timeout");

    expect(failure).toBeInstanceOf(RemoteError);
    expect(failure.code).toBe("DEVICE_TIMEOUT");
    expect(failure.message).toBe("Device response timeout");
  });

  test("details도 함께 도착한다", async () => {
    const failure = await failureOf("withDetails");

    expect(failure.code).toBe("BUSY");
    expect(failure.details).toEqual({ retryAfterMs: 500 });
  });

  test("details가 null이어도 null 그대로 도착한다", async () => {
    const failure = await failureOf("nullDetails");

    expect(failure.code).toBe("BUSY");
    expect(failure.details).toBeNull();
    expect("details" in failure).toBe(true);
  });

  test("그 RPC에 선언하지 않은 코드는 INTERNAL로 바뀐다", async () => {
    const failure = await failureOf("undeclared");

    expect(failure.code).toBe("INTERNAL");
  });

  test("값 규칙을 어긴 details는 INTERNAL로 바뀐다", async () => {
    const failure = await failureOf("badDetails");

    expect(failure.code).toBe("INTERNAL");
  });
});

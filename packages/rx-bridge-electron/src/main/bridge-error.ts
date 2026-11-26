import type { BridgeValue } from "../protocol/index.js";

/** `bridgeError`가 만드는 값. `serializeError`가 읽는 `code`·`message`·`details` 형태다. */
export type DomainError = Error & {
  readonly code: string;
  readonly details?: BridgeValue;
};

/**
 * RPC handler가 던질 도메인 에러를 만든다. Renderer가 `RemoteError`의
 * `code`·`message`·`details`로 받는다.
 *
 * `code`를 `options.errors`에서 그 RPC의 허용 목록에 선언하지 않으면 Renderer는
 * 이 에러 대신 `INTERNAL`을 받는다. `message`·`details`가 값 규칙이나 크기 한도를
 * 어겨도 `INTERNAL`이다. 이 함수는 `details`를 검사하지 않는다. 검증은 Main의
 * 오류 직렬화(`serializeError`)가 전송 직전에 한다.
 *
 * @param code `options.errors`에 선언한 도메인 에러 코드
 * @param message 사람이 읽는 설명. 문자열이어야 한다
 * @param details 선택 부가 정보. 값 규칙을 만족하는 값이어야 한다. `null`은 값이라 그대로
 * 전달되고, `undefined`는 생략과 같아 `details` 속성을 만들지 않는다.
 * @returns `code`와 선택적 `details`를 가진 `Error`
 */
export function bridgeError(
  code: string,
  message: string,
  details?: BridgeValue,
): DomainError {
  return Object.assign(
    new Error(message),
    details === undefined ? { code } : { code, details },
  );
}

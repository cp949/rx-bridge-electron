# 사용처가 반복 작성하던 세 가지를 독립 helper 함수로 공개한다

- 관련: [ADR 0024](0024-remote-state-snapshot-store.md), [ADR 0011](0011-authorize-exception-internal.md), [ADR 0016](0016-sender-admission.md)

## 상황

사용성 검토에서 사용처가 같은 코드를 반복해 작성하는 곳 세 군데가 확인됐다. 셋 다 이 패키지의 동작에 맞춰 써야 하고, 틀려도 조용히 넘어간다.

1. **snapshot 값 판별.** `status === "current" || status === "stale"`일 때만 `value`가 있다. demo에 같은 판별이 두 곳(`App.tsx`, `RelayPanel.tsx`) 있었다.
2. **origin 정규화.** adapter는 요청 frame의 URL을 `URL.origin`으로 바꾸되, custom 프로토콜처럼 `"null"`이 나오면 `${protocol}//${host}`로 조립한다. 이 함수는 adapter 안 비공개라 demo가 복제했다(`apps/demo/src/main/origin.ts`). 복제본이 어긋나면 `allowedOrigins`와의 문자열 완전 일치가 깨지고, Renderer는 `INTERNAL`만 받는다.
3. **도메인 에러 생성.** `serializeError`는 `code`·`message`·`details`를 duck typing으로 읽는다. README는 `Object.assign(new Error(...), { code })` 패턴을 안내했다. 형태를 알아야 쓸 수 있다.

## 결정

세 함수를 각각 독립 함수로 공개한다. 기존 타입과 동작은 바꾸지 않는다.

| 함수                                      | 진입점      | 동작                                                                               |
| ----------------------------------------- | ----------- | ---------------------------------------------------------------------------------- |
| `snapshotValue(snapshot): T \| undefined` | `/renderer` | `current`·`stale`이면 `value`, 아니면 `undefined`                                  |
| `allowedOriginOf(url): string`            | `/main`     | adapter가 요청 frame URL에 쓰는 정규화와 같은 함수. `allowedOrigins` 항목을 만든다 |
| `bridgeError(code, message, details?)`    | `/main`     | `code`(·`details`)를 가진 `Error`를 만든다. 반환 타입은 `DomainError`              |

1. **`snapshotValue`는 `T | undefined`를 돌려준다.** `RemoteStateSnapshot`은 바뀌지 않는다([ADR 0024](0024-remote-state-snapshot-store.md)의 "독립 함수" 방침). `undefined`도 State의 유효한 값이므로, `T`에 `undefined`가 있으면 반환된 `undefined`는 "값 없음"과 구분되지 않는다. 이 경우 `snapshot.status`를 직접 본다. `null`은 값이 있는 경우라 `??`가 아니라 `=== undefined`로 비교한다. JSDoc과 README에 명시한다.
2. **`allowedOriginOf`는 adapter가 같은 함수를 호출한다.** 복제본이 아니라 한 함수이므로 helper가 만든 문자열과 adapter가 판정하는 origin이 항상 같다. 입력은 URL 문자열이고, URL로 해석할 수 없으면 `TypeError`다. `allowedOrigins` 비교는 기존대로 문자열 완전 일치다. 경로·query·hash는 버려지고, 끝에 `/`가 붙은 항목은 일치하지 않는다.
3. **`bridgeError`는 `options.errors`를 대신하지 않는다.** `code`를 그 RPC의 허용 목록에 선언하지 않으면 Renderer는 `INTERNAL`을 받는다([ADR 0011](0011-authorize-exception-internal.md)의 분류와 같다). `details`의 값 규칙·크기 한도 검사는 기존 `serializeError`가 전송 직전에 한다. helper는 검사하지 않는다. 반환값은 클래스가 아니라 `Error`에 속성을 붙인 값이라 `instanceof` 계약을 새로 만들지 않는다.

## 대안과 기각 사유

- **`snapshotValue` 반환을 `{ hasValue, value }` 래퍼로.** `undefined` 값 모호함은 풀리지만 호출마다 객체를 만들고 호출부가 길어져 판별 반복을 줄이는 목적과 어긋난다. `snapshot.status`가 항상 남아 있어 모호한 경우의 우회 경로가 있다.
- **`snapshotValue(snapshot, fallback)`.** `undefined`·`null` 값 처리가 호출부마다 달라진다.
- **`RemoteStateSnapshot`에 `value`를 항상 두기.** 공개 계약 변경이다. 모든 소비자의 판별 분기가 바뀐다. [ADR 0024](0024-remote-state-snapshot-store.md)가 snapshot에 error를 추가하는 안을 기각한 이유(공개 계약 변경, 소비자 판별 분기 변경)와 같다.
- **`originOf`라는 일반 이름.** `/main` 공개 이름으로는 용도가 모호하다. 반환값을 `allowedOrigins`와 비교한다는 용도를 이름에 둔다.
- **`bindElectronBridge`가 `allowedOrigins` 항목을 정규화해서 받기.** 보안 경계의 비교 규칙을 바꾸는 일이다. 이번 범위 밖이고, 문자열 완전 일치를 유지한다.
- **`bridgeError`가 `details`를 검사하고 던지기.** 검증이 두 곳이 된다. 값 규칙 한 곳(`parseBridgeValue`)에 맡긴다.
- **`BridgeError` 클래스.** `instanceof`가 공개 계약이 된다. duck typing 입력을 받는 `serializeError`와 맞지 않는다.

## 한계

- `bridgeError`의 `code`와 `ErrorsFor`의 목록은 타입으로 연결되지 않는다. 선언 누락은 런타임에 `INTERNAL`로만 드러난다.
- `allowedOriginOf`는 정규화일 뿐 신뢰 판정이 아니다. `"file://"`은 모든 `file:` 문서와 일치한다.
- Renderer의 handshake 실패는 origin 불일치와 `attach` 누락을 구분하지 않는다. 구분은 Main `diagnostics`의 `rejected` 사유로 한다.

## 관련 ADR

- [ADR 0024](0024-remote-state-snapshot-store.md) — `RemoteStateSnapshot` 불변과 독립 함수 방침. `snapshotValue`는 이를 따른다.
- [ADR 0016](0016-sender-admission.md) — origin 판정은 sender admission이 한다. 이 ADR은 비교 규칙을 바꾸지 않는다.
- [ADR 0011](0011-authorize-exception-internal.md) — 선언하지 않은 예외는 `INTERNAL`이다.

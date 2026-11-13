# Electron Rx Bridge

Main과 렌더러 사이의 요청과 스트림이 어떤 문서에 속하는지 구분하는 언어.

## Language

**렌더러 문서 세션 (renderer document session)**:
하나의 렌더러 문서가 브리지를 사용하는 동안 유지되는 소유 단위. 같은 창에서 문서가 교체되면 이전 세션과 구별된다.
_Avoid_: 창 세션, 클라이언트 세션

**종료 (dispose)**:
소유자가 명시적으로 내리는 되돌릴 수 없는 종료다. Renderer API, Main 서버, Electron bind에 적용된다.
_Avoid_: close, shutdown(구분 없이 섞어 쓰기)

**은퇴 (retire)**:
렌더러 문서 세션이 수명 사건으로 끝나는 것이다. 수명 사건은 main-frame navigation(main frame이 실제로 새 문서로 commit되는 시점 — [ADR 0019](docs/adr/0019-navigation-retire-on-commit.md)), renderer 종료, webContents 파괴, detach, 서버 종료다. retire된 client ID는 재사용하지 않는다.

**sender admission**:
요청을 보낸 frame·origin·clientId가 현재 렌더러 문서 세션에 속하는지 판정하는 것이다. `DocumentSessions`의 private `#admit`이 disposed·미attach → `sender-unauthorized`, subframe이거나 현재 main frame이 아님 → `frame-not-main`, 허용 목록 밖 origin → `origin-not-allowed` 순으로 판정하고, `establish`(handshake·RPC·subscribe)와 `current`(cancel·unsubscribe·acknowledge)가 이어서 client 판정(retired clientId, 경합)까지 마쳐 세션 또는 사유를 돌려준다. 채널과 무관하게 같은 사유를 낸다. 아래 "구독(subscription)"의 admission(ID 형식·watermark·등록 조회·slot·`authorize`)과는 다른 개념이다 — 그 admission은 sender admission을 통과해 세션을 얻은 뒤의 다음 단계다.
_Avoid_: sender 검증, origin check(단독)

**구독 (subscription)**:
렌더러 문서 세션이 소유하는 State/Event 전달 단위. `subscriptionId`로 식별하며, 수명은 admission(ID 형식·watermark·등록 조회·slot·`authorize`)부터 terminal 전송과 slot 반환까지다. 세션이 retire되면 함께 끝난다. Main에서는 `Subscriptions` 모듈이 소유한다. consumer 1건의 전달 창(ack 게이트·terminal drain·선점 종료, sequence 번호)은 내부 module `DeliveryWindow`가 소유한다. State/Event upstream 연결(key별 공유·scoped 개별, 늦게 합류한 State 현재값)은 내부 module `Upstreams`가 소유한다. 구독 1건은 대기부터 terminal까지 slot 1개를 쓰고, 그 slot 회계·전역 집계·retire listener 연동은 내부 module `SessionSlots`가 소유한다.
_Avoid_: stream consumer, 스트림 세션

**Event 전달 방식 (event delivery)**:
Event source가 upstream을 구독자와 공유하는 방식이다. `broadcast`는 key당 upstream `Observable` 하나를 구독자들이 공유한다(plain `Observable`을 그대로 넘기면 `broadcast`와 기본 buffer로 정규화한다). `scoped`는 구독마다 factory가 `BridgeContext`로 upstream을 새로 만들어 구독 사이에 값이 섞이지 않는다. 정규화는 Main 등록(`buildRegistrationTableFromImpl`)이 등록 시점에 한 번 하고, `Subscriptions` 내부 module `Upstreams`가 정규화된 두 갈래를 읽는다. State entry는 정규화 대상이 아니다(이미 등록 시점에 검증된다).

**RPC 요청 (rpc request)**:
렌더러 문서 세션이 소유하는 요청-응답 단위. `requestId`로 식별하며, 수명은 등록 조회·slot 획득부터 handler 종료와 slot 반환까지다. 응답이 취소·deadline으로 먼저 나가도 slot은 handler가 끝날 때 반환한다. 세션이 retire되면 취소된다. Main에서는 `RpcRequests` 모듈이 소유한다. slot 회계와 retire listener 연동은 내부 module `SessionSlots`가 소유한다(구독의 `SessionSlots`와 같은 class, 인스턴스는 따로다).
_Avoid_: RPC 호출(call), dispatch

**operation key (wire key)**:
`category:domain/op` 형식의 식별자다(예: `rpc:device/connect`). 등록 table의 key, handshake manifest의 key, `authorize(context, operation)`가 받는 `BridgeOperation`의 `key`, 진단 이벤트의 `key`가 모두 이 형식을 쓴다. `BridgeOperation`은 같은 key를 `category`·`domain`(segment 배열)·`operation`으로 분해해 함께 담은 동결 객체이고, Main 등록이 operation마다 한 번 만든다 — `authorize`를 쓰는 앱 코드가 wire key 문자열을 파싱하지 않게 하려는 것이다([ADR 0018](docs/adr/0018-authorize-structured-operation.md)). 문법(생성·분해, segment·예약어 검증, 경로 충돌 검사)은 `src/protocol/operation-key.ts` 하나가 소유하고, Main 등록(`buildRegistrationTableFromImpl`)과 Renderer manifest 파서(`createRendererApi`)가 각각 호출한다.
_Avoid_: table key(`domain/op`, category 없는 조회 전용 표기 — 더는 쓰지 않는다)

**연결 설정 (IPC setup)**:
Main·preload·Renderer를 Electron IPC로 잇는 설정 코드다. Main의 `bindElectronBridge`·`attach`, preload의 `exposeBridgeInMainWorld`, Renderer의 `createRendererApi`가 해당한다. 생략 가능한 인자와 기본값은 [ADR 0013](docs/adr/0013-wiring-defaults.md)이 정한다. 서버 내부 모듈을 엮는 코드는 "조립"이라 부르고 이 용어와 구분한다.
_Avoid_: 배선(wiring)

**계약 (contract)**:
런타임 값이 아니라 순수 TS 타입 `B`다. 도메인들의 중첩 객체 타입이며, 각 도메인 노드는 `rpc`·`state`·`event` 중 있는 카테고리만 키로 갖고 그 외 키는 하위 namespace로 재귀 처리한다(ADR 0007 계층). 값을 갖지 않으므로 런타임 계약 조합·등록 함수가 없다.
_Avoid_: 계약을 런타임 descriptor 트리로 조합하던 옛 함수들(제거됨, 근거는 ADR 0012)

**`BridgeApi<B>` / `BridgeImpl<B>`**:
계약 타입 `B`에서 파생하는 타입. `BridgeApi<B>`는 Renderer 호출 트리의 기본 모양(RPC→`Promise`, State→`RemoteState`, Event→`Observable`)이고, `BridgeImpl<B>`는 Main이 `createBridgeServer<B>(impl, options)`에 넘기는 구현 타입(RPC handler, `CurrentValueSource`, `EventSource`)이다. 계약과 구현의 일치는 이 두 타입이 같은 `B`에서 파생한다는 사실 자체로 컴파일 타임에 보장된다.
Renderer 소비자가 `createRendererApi<B>()`로 받는 공개 타입은 `RendererApi<B>`다 — `BridgeApi<B>`의 RPC마다 `CallOptions`(취소·타임아웃) 인자를 더하고 루트에 `dispose()`를 붙인 것이다.
_Avoid_: 계약에서 Renderer 타입을 추론하던 옛 타입, 도메인 조합 함수가 반환하던 구현 객체(모두 제거됨, 근거는 ADR 0012)

**`SchemasFor<B>` / `ErrorsFor<B>`**:
계약과 같은 모양의 선택적 중첩 map 타입. `SchemasFor<B>`는 `createBridgeServer`의 `options.schemas`에 두는 operation 단위 선택 검증 스키마(없으면 도메인 스키마 없이 통과, 구조·크기 검사는 항상 유지)이고, `ErrorsFor<B>`는 `options.errors`에 두는 RPC별 허용 도메인 에러 코드 목록이다.
_Avoid_: descriptor(`rpc()`/`state()`/`event()`)에 스키마를 항상 붙여야 했던 옛 모델(제거됨)

**허용 origin (allowed origin)**:
`bindElectronBridge`의 `allowedOrigins` 항목이다. 요청 frame의 URL을 `allowedOriginOf`로 정규화한 문자열(`file://`, `http://localhost:5173`, `app://.`)과 완전 일치할 때만 sender admission의 origin 판정을 통과한다. 경로·query·hash·끝의 `/`는 없다. 판정 자체는 sender admission이 한다([ADR 0028](docs/adr/0028-small-framework-neutral-helpers.md), [ADR 0016](docs/adr/0016-sender-admission.md)).
_Avoid_: 신뢰 URL, origin 패턴(와일드카드·접두어 비교가 아니다)

**도메인 에러 (domain error)**:
handler가 던지는 `code`·`message`·`details?` 형태의 `Error`다. `bridgeError`가 만들고, `options.errors`에 그 RPC의 `code`를 선언한 경우에만 Renderer에 `RemoteError`로 그대로 전달된다. 선언하지 않았거나 값 규칙을 어기면 `INTERNAL`이다([ADR 0028](docs/adr/0028-small-framework-neutral-helpers.md)).
_Avoid_: 커스텀 에러 클래스(`instanceof`로 구분하는 계약이 아니다)

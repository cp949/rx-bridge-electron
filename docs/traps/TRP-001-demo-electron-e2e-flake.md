# TRP-001 `apps/demo` electron e2e 테스트의 간헐적 "Controller window missing" 실패

- 상태: RESOLVED
- 적용 조건(과거): `apps/demo/test/demo.electron.test.ts`를 실행할 때.

## 오해하기 쉬운 신호

`test/demo.electron.test.ts`의 테스트가 `Controller window missing` 메시지로 간헐적으로 실패했다. 방금 만든
코드 변경 때문처럼 보였지만, `apps/demo` 소스를 건드리지 않은 커밋에서도 재현됐다.

## 원인

테스트의 확인 시점 문제다. renderer는 `createRendererApi`가 끝난 뒤에 화면을 그린다. `windowFor`는 창이 열린
직후 label을 한 번만 확인했다. 재현 스크립트에서 놓친 21번은 모두 3–48ms 뒤에 label이 나타났다.

[TRP-003](TRP-003-electron-renderer-global-race.md)과 같은 계열의 경쟁이다.

## 해결

커밋 `1b7e165`에서 `windowFor`가 `expect.poll`로 최대 10초 다시 확인한다. 앱 코드는 바꾸지 않았다.

| 시점    | `demo.electron.test.ts` 반복 실행 결과       |
| ------- | -------------------------------------------- |
| 수정 전 | 15번 중 3번 실패                             |
| 수정 후 | 40번 모두 4/4 통과. 10번은 CPU 부하를 걸었다 |

`Controller window missing`이 다시 나면 알려진 flake로 넘기지 않는다. 10초를 기다려도 label이 없다는
뜻이므로 원인을 새로 조사한다.

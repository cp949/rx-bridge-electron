# TRP-007 core dump가 켜진 환경에서 늦게 오는 `render-process-gone`

- 상태: ACTIVE
- 적용 조건: 실제 Electron 시험에서 renderer를 crash시키고 `render-process-gone`이나 그 뒤의 처리를 기다릴 때.

## 오해하기 쉬운 신호

core dump가 꺼진 환경에서는 반복 실행해도 통과한다. core dump가 켜진 환경에서는
`expected [] to include 'render-process-gone'`로 실패한다. 이벤트가 오지 않는 것처럼 보인다.

## 원인

로컬 Linux(`core_pattern`이 apport로 pipe)에서 crash부터 `render-process-gone`까지의 시간을 쟀다.

| 조건                  | 지연       |
| --------------------- | ---------- |
| `ulimit -c 0`         | 118–123ms  |
| `ulimit -c unlimited` | 673–1014ms |

CPU 부하를 더하면 `expect.poll` 기본 한도 1000ms를 넘는다. `ulimit -c unlimited`, `taskset -c 0,1`,
busy loop 4개 조건에서 5번 모두 실패했다.

GitHub Actions에서도 같은 메시지로 2번 실패했고, 대기 한도를 늘린 커밋 `b3536bc`는 통과했다. runner의
core dump 설정은 확인하지 않았다.

## 탐지/회피

- renderer process의 종료와 재시작을 기다리는 `expect.poll`에는 `timeout`을 지정한다. 시험 전체 한도도 함께
  늘린다. 예: `packages/rx-bridge-electron/test/electron/multi-window/navigation.electron.test.ts`.
- crash 시험을 새로 만들면 `ulimit -c unlimited`에서도 실행한다.
- core dump를 켜고 재현하면 core 파일이 남는다. process 메모리가 담기므로 저장 위치와 삭제 권한을 먼저
  확인한다.

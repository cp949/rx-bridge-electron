# @cp949/rx-bridge-electron 배포

유지보수자용 npm 배포 절차다.

| 담당                                                   | 하는 일                         |
| ------------------------------------------------------ | ------------------------------- |
| [release-it](https://github.com/release-it/release-it) | 버전 올림, 커밋, tag 생성, push |
| GitHub Actions(`.github/workflows/release.yml`)        | `v*` tag push에서 npm 배포      |

위험도: 높음

롤백: 불가.

- npm에 배포한 버전은 덮어쓰지 못한다. 문제는 다음 patch 버전으로 고친다.
- tag를 push하면 배포가 시작된다. push 전에 확인한다.
- 원격 tag 삭제는 별도의 위험 작업이다.

> release-it은 유지보수자가 터미널에서 직접 실행한다. 에이전트는 실행하지 않는다.

## 최초 1회 설정

npm 토큰은 쓰지 않는다. trusted publishing(OIDC)으로 인증한다.

1. npmjs.com의 `@cp949/rx-bridge-electron` 패키지 Settings에서 Trusted Publisher를 추가한다.
2. 아래 값을 입력한다.
   - Publisher: GitHub Actions
   - Organization or user: `cp949`
   - Repository: `rx-bridge-electron`
   - Workflow filename: `release.yml`
3. `release.yml` 파일명을 바꾸면 등록도 바꾼다.

## 전제 조건

- Node.js `>=24`와 `package.json`의 `packageManager`가 지정한 pnpm을 쓴다.
- `main`에서 실행한다. tag 커밋이 `origin/main`에 없으면 workflow가 배포하지 않는다.
- 작업 트리가 깨끗해야 한다. dirty 상태면 release-it이 중단한다.
- 현재 branch에 upstream과 `origin` push 권한이 있어야 한다.
- 로컬에서 Electron 시험을 실행할 display가 있어야 한다.

## 배포

루트에서 실행한다.

```sh
# 실제 변경 없이 흐름만 확인
pnpm release-it --dry-run

# 배포
pnpm release-it
```

추가 인자는 release-it에 전달된다. 예: `pnpm release-it patch`, `pnpm release-it minor`.

순서:

1. `before:init` hook이 `pnpm release:check`를 실행한다.
   - 대상: `verify`(build 포함), `lint:package`(publint, attw), `npm pack --dry-run`.
   - 하나라도 실패하면 중단한다.
   - 실패하면 마지막 100줄과 전체 로그 경로를 보여 준다.
   - hook 문자열에 `${`를 쓰지 않는다. release-it이 `${...}`를 template으로 해석한다.
2. 버전을 선택한다. `packages/rx-bridge-electron/package.json`의 `version`을 올린다.
3. `chore: v<version>을 배포한다` 커밋, annotated tag `v<version>`, `origin` push(`--follow-tags`)를 수행한다.
4. tag push가 `release.yml`을 실행한다.
   - tag 커밋이 `origin/main`에 있는지 확인한다.
   - tag와 패키지 `version`이 같은지 확인한다.
   - `pnpm release:check`를 실행한다.
   - demo 앱을 패키징하고 패키징한 앱을 시험한다.
   - `npm publish --provenance --access public`으로 배포한다. `prepublishOnly`가 `dist`를 다시 빌드한다.

- 각 단계 전에 release-it이 확인 prompt를 띄운다.
- release-it은 publish하지 않는다(`npm.publish: false`).
- GitHub Release는 만들지 않는다.
- 배포 결과는 Actions의 Release 실행과 `npm view @cp949/rx-bridge-electron version`으로 확인한다.

## 수동 실행

`release.yml`을 수동 실행(`workflow_dispatch`)하면 배포하지 않는다.

- 검증과 `npm publish --dry-run`만 한다.
- 현재 버전이 이미 배포됐으면 dry-run을 건너뛴다. npm이 배포된 버전의 dry-run을 거부하기 때문이다.
- workflow 파일이 `main`에 있어야 수동 실행할 수 있다.

## 실패 후 조치

release-it은 push 전에 중단되면 로컬 변경을 자동으로 rollback한다.

| 상황                           | 조치                                                                 |
| ------------------------------ | -------------------------------------------------------------------- |
| push 전에 release-it 중단      | 원인을 해결하고 다시 실행한다.                                       |
| release-it의 `git push` 실패   | 로컬 커밋과 tag가 남는다. `git push --follow-tags`로 다시 시도한다.  |
| publish 전에 workflow 실패     | npm에는 배포되지 않았다. 원인을 해결하고 새 patch 버전으로 배포한다. |
| publish 단계에서 workflow 실패 | `npm view @cp949/rx-bridge-electron versions`를 먼저 확인한다.       |
| 위 확인에서 버전이 있음        | 되돌리지 않는다. 다음 patch 버전으로 고친다.                         |
| 위 확인에서 버전이 없음        | Actions에서 실패한 실행을 다시 실행한다.                             |

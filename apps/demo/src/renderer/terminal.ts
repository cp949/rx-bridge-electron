// 시리얼 터미널 표시용 줄 목록 관리. 오래 실행해도 메모리가 늘지 않도록 줄 수를 제한한다.
import type { SerialLine } from "../bridge/device-contract.js";

/** 터미널이 보관하는 최대 줄 수 */
export const MAX_TERMINAL_LINES = 500;

/**
 * 터미널 줄 목록 끝에 새 줄을 붙인다. 최대 줄 수를 넘으면 오래된 줄부터 버린다.
 *
 * @param lines 현재 줄 목록. 변경하지 않는다.
 * @param line 추가할 줄
 * @returns 새 줄이 추가된 새 목록(최대 `MAX_TERMINAL_LINES`개)
 */
export function appendTerminalLine(
  lines: readonly SerialLine[],
  line: SerialLine,
): readonly SerialLine[] {
  const next = [...lines, line];
  return next.length <= MAX_TERMINAL_LINES
    ? next
    : next.slice(-MAX_TERMINAL_LINES);
}

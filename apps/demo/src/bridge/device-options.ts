// 가상 장치의 설정 선택지. 허용 값 목록은 Main의 스키마 검증과
// Renderer의 `<select>` 옵션이 함께 쓴다.

/** 선택할 수 있는 초당 생성 메시지 수 */
export const rateValues = [10, 100, 1000, 10000] as const;
export type RateValue = (typeof rateValues)[number];
const rateLabels: Readonly<Record<RateValue, string>> = {
  10: "10/s",
  100: "100/s",
  1000: "1000/s",
  10000: "10000/s stress",
};

/** 초당 생성 수 `<select>`에 쓰는 `{ value, label }` 목록 */
export const rateOptions = rateValues.map((value) => ({
  value,
  label: rateLabels[value],
}));

/** 선택할 수 있는 Main 측 샘플링 간격(ms). 0은 샘플링 없이 전부 전달한다. */
export const samplingValues = [0, 10, 100] as const;
export type SamplingValue = (typeof samplingValues)[number];
const samplingLabels: Readonly<Record<SamplingValue, string>> = {
  0: "Off",
  10: "10 ms",
  100: "100 ms",
};

/** Main 샘플링 간격 `<select>`에 쓰는 `{ value, label }` 목록 */
export const samplingOptions = samplingValues.map((value) => ({
  value,
  label: samplingLabels[value],
}));

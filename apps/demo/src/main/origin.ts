/**
 * URL에서 origin 문자열을 뽑는다.
 *
 * 커스텀 프로토콜(`app://`)은 `URL.origin`이 `"null"`이라서 허용 origin과 비교할 수 없다.
 * 이 경우 `프로토콜//호스트` 형태로 직접 조립한다.
 *
 * @param url origin을 구할 URL 문자열
 * @returns 비교에 쓸 origin 문자열
 */
export function originOf(url: string): string {
  const parsed = new URL(url);
  return parsed.origin === "null"
    ? `${parsed.protocol}//${parsed.host}`
    : parsed.origin;
}

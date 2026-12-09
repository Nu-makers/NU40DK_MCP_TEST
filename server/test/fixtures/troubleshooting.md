# 문제 해결 (테스트용 fixture)

이 문서는 knowledge.test.mjs의 파서 테스트에만 쓰입니다.

## 포트를 열 수 없음

패턴: `Access is denied` | `could not open port`

- 증상: 업로드할 때 포트를 열 수 없다고 나와요.
- 원인: Arduino IDE 시리얼 모니터가 포트를 잡고 있어요.
- 해결:
  1. 시리얼 모니터를 닫아요.
  2. 다시 upload 해요.

## 잘못된 정규식이 섞인 항목

패턴: `([unclosed` | `fixture-good-pattern-\d+`

- **증상**: 테스트용
- **원인**: 테스트용 원인
- **해결**: 테스트용 해결

## 패턴 없는 항목

증상: 패턴이 없어도 파싱은 되어야 해요.

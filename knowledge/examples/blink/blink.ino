// blink: 보드의 LED1(LED_BUILTIN, 13번 핀)을 0.5초마다 깜빡입니다.
// 배선: 필요 없음 (온보드 LED 사용)
//
// [중요 1] NU40DK 온보드 LED 는 LOW 일 때 켜지고 HIGH 일 때 꺼집니다(반대 논리).
//          코어의 LED_STATE_ON 값(1)은 실제 회로와 반대이니 쓰지 마세요.
// [중요 2] 맨 위에 Adafruit_TinyUSB.h 를 꼭 넣으세요. 넣지 않으면 업로드 후
//          USB 포트(COM)가 사라져서, 다음 업로드 때 RESET 버튼을 두 번 빠르게
//          눌러 부트로더로 들어가야 합니다.
#include <Adafruit_TinyUSB.h>

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);     // LED 핀을 출력으로 설정
}

void loop() {
  digitalWrite(LED_BUILTIN, LOW);   // LED 켜기 (온보드 LED 는 LOW = 켜짐)
  delay(500);
  digitalWrite(LED_BUILTIN, HIGH);  // LED 끄기 (HIGH = 꺼짐)
  delay(500);
}

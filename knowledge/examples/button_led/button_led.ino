// button_led: 버튼을 누르면 LED1 이 켜집니다.
// 배선 (일반 푸시 버튼): 한쪽 다리 → 42번 핀 (P1.10),  대각선 반대쪽 다리 → GND
// 배선 (KY-004 버튼 모듈): S → 42번,  - → GND,  +(가운데) → 3V3
//   (KY-004 는 모듈마다 눌렀을 때 LOW/HIGH 가 다를 수 있으니 시리얼로 먼저 확인)
// 외부 버튼이 없으면 BUTTON_PIN 을 PIN_BUTTON1(11, 온보드 버튼 S1)로 바꾸세요.
// 온보드 LED 는 LOW = 켜짐, HIGH = 꺼짐 입니다.
#include <Adafruit_TinyUSB.h>

const int BUTTON_PIN = 42;          // 버튼 신호 핀
const int LED_PIN = LED_BUILTIN;    // 온보드 LED1 (13)

void setup() {
  Serial.begin(115200);
  // INPUT_PULLUP: 평소에는 HIGH, 버튼을 누르면 GND와 연결되어 LOW
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH);                       // LED 끄고 시작
}

void loop() {
  bool pressed = (digitalRead(BUTTON_PIN) == LOW);   // LOW = 눌림
  digitalWrite(LED_PIN, pressed ? LOW : HIGH);       // 눌리면 켜기(LOW)

  static bool last = false;
  if (pressed != last) {                             // 상태가 바뀔 때만 출력
    Serial.println(pressed ? "눌림" : "뗌");
    last = pressed;
  }
  delay(20);                                         // 간단한 떨림(바운스) 방지
}

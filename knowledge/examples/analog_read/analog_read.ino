// analog_read: 가변저항(포텐셔미터) 또는 조도 센서(KY-018) 값을 읽어 출력합니다.
// 배선 (가변저항):
//   양쪽 다리 → 3V3, GND   /  가운데 다리 → A1 (3번 핀, P0.03)
// 배선 (KY-018 조도 센서):
//   S → A1 (3번 핀)   /  가운데(+) → 3V3   /  - → GND
// [주의] 아날로그 입력에는 3.3V 보다 높은 전압을 넣으면 안 됩니다. 센서 VCC는 3V3 에!
#include <Adafruit_TinyUSB.h>

const int SENSOR_PIN = A1;   // A1 = 3번 핀

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  // 기본 기준전압은 내부 3.6V 입니다. AR_VDD4 로 바꾸면 0~3.3V 가 0~1023 이 됩니다.
  analogReference(AR_VDD4);
}

void loop() {
  int raw = analogRead(SENSOR_PIN);          // 0 ~ 1023 (10비트)
  float volt = raw * 3.3 / 1023.0;           // 전압으로 바꾸기
  Serial.print("값: ");
  Serial.print(raw);
  Serial.print("  전압: ");
  Serial.print(volt, 2);
  Serial.println(" V");
  delay(200);
}

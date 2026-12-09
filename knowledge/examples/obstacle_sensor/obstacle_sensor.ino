// obstacle_sensor: 적외선 장애물 감지 센서(KY-032)로 물체가 가까이 오면 LED1 을 켭니다.
// 배선 (KY-032):
//   OUT → 42번 핀 (장애물이 있으면 LOW)
//   +   → 3V3
//   GND → GND
//   EN  → 연결하지 않음 (점퍼가 꽂혀 있으면 항상 동작)
// 감지 거리는 모듈의 가변저항 2개로 조절합니다. (약 2~40cm)
#include <Adafruit_TinyUSB.h>

const int SENSOR_PIN = 42;

void setup() {
  Serial.begin(115200);
  pinMode(SENSOR_PIN, INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  bool obstacle = (digitalRead(SENSOR_PIN) == LOW);   // LOW = 장애물 있음
  digitalWrite(LED_BUILTIN, obstacle ? LOW : HIGH);   // 온보드 LED: LOW = 켜짐

  static bool last = false;
  if (obstacle != last) {
    Serial.println(obstacle ? "장애물 감지!" : "없음");
    last = obstacle;
  }
  delay(20);
}

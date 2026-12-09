// ultrasonic: 초음파 거리 센서(HC-SR04)로 거리를 cm 로 잽니다.
// 배선 (HC-SR04 는 5V 센서입니다!):
//   VCC  → VBUS (USB 5V)
//   GND  → GND
//   Trig → 43번 핀 (보드 3.3V 출력으로도 동작)
//   Echo → 분압 저항을 거쳐 42번 핀   ← 꼭 지키세요!
//          Echo ─[1kΩ]─┬─ 42번 핀
//                      └─[2kΩ]─ GND     (5V → 약 3.3V 로 낮춤)
// HC-SR04P / RCWL-1601 같은 3.3V 버전은 VCC → 3V3, Echo 를 바로 42번에 연결해도 됩니다.
#include <Adafruit_TinyUSB.h>

const int TRIG_PIN = 43;
const int ECHO_PIN = 42;

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);
}

void loop() {
  // 10us 펄스로 초음파 발사
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  // 돌아오는 시간 측정 (최대 30ms 기다림 ≈ 5m)
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL);
  if (us == 0) {
    Serial.println("측정 실패 (너무 멀거나 배선 확인)");
  } else {
    float cm = us / 58.0;   // 소리 왕복 시간 → cm
    Serial.print("거리: ");
    Serial.print(cm, 1);
    Serial.println(" cm");
  }
  delay(100);
}

// servo_sweep: SG90 서보모터를 0도 → 180도 → 0도로 천천히 움직입니다.
// 라이브러리: Servo (NU40DK 코어에 내장, 설치 필요 없음)
// 배선 (SG90):
//   주황/노랑(신호) → 42번 핀 (P1.10)
//   빨강(+)         → VBUS (USB 5V)   ← 서보는 5V 전원이 좋습니다
//   갈색/검정(-)    → GND
// [주의] 서보가 움직일 때 전류가 많이 흐릅니다. 서보 1개까지만 보드에서 전원을 쓰고,
//        여러 개는 외부 5V 전원을 쓰세요(GND 는 보드와 공통 연결).
#include <Adafruit_TinyUSB.h>
#include <Servo.h>

const int SERVO_PIN = 42;
Servo myServo;

void setup() {
  myServo.attach(SERVO_PIN);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 2) {
    myServo.write(angle);   // 각도 지정 (0~180)
    delay(15);
  }
  for (int angle = 180; angle >= 0; angle -= 2) {
    myServo.write(angle);
    delay(15);
  }
}

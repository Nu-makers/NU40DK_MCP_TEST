// pwm_fade: analogWrite(PWM)로 LED 밝기를 서서히 밝게/어둡게 바꿉니다.
// 기본: 온보드 LED1(13번) 사용 → 배선 필요 없음
//   온보드 LED 는 LOW = 켜짐 이라 PWM 값도 반대입니다: 0 = 가장 밝게, 255 = 꺼짐.
// 외부 LED: LED 긴 다리(+) → 1kΩ 저항 → 42번 핀,  짧은 다리(-) → GND
//   외부 LED 는 255 = 가장 밝게 이므로 LED_PIN 을 42, ONBOARD 를 false 로 바꾸세요.
// nRF52840 은 거의 모든 GPIO 에서 PWM 이 됩니다. (값 범위 0~255)
#include <Adafruit_TinyUSB.h>

const int LED_PIN = LED_BUILTIN;   // 13
const bool ONBOARD = true;         // 온보드 LED 면 true (밝기 반대)

void setBrightness(int b) {        // b: 0(꺼짐) ~ 255(가장 밝게)
  analogWrite(LED_PIN, ONBOARD ? 255 - b : b);
}

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  for (int b = 0; b <= 255; b++) {   // 점점 밝게
    setBrightness(b);
    delay(5);
  }
  for (int b = 255; b >= 0; b--) {   // 점점 어둡게
    setBrightness(b);
    delay(5);
  }
}

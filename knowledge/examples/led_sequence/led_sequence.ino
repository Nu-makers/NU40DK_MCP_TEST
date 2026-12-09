// led_sequence: 온보드 LED1 → LED2 → LED3 → LED4 를 차례로 켜는 보드 테스트입니다.
// (처음 설치를 확인할 때 쓰는 테스트 스케치입니다. Serial 을 쓰지 않습니다.)
// 배선: 필요 없음
//
// NU40DK 온보드 LED 는 LOW = 켜짐, HIGH = 꺼짐 입니다.
// 코어의 LED_STATE_ON(1)은 회로와 반대라서 쓰지 않고 LOW/HIGH 를 직접 씁니다.
// Adafruit_TinyUSB.h 는 Serial 을 쓰지 않아도 넣어 둡니다.
// 이 줄이 있어야 업로드 후에도 USB 포트가 살아 있어 다음 업로드가 쉽습니다.
#include <Adafruit_TinyUSB.h>
#include <Arduino.h>

const uint8_t LED_PINS[] = {
  PIN_LED1,   // 13
  PIN_LED2,   // 14
  PIN_LED3,   // 15
  PIN_LED4    // 16
};

const size_t LED_COUNT = sizeof(LED_PINS) / sizeof(LED_PINS[0]);
const unsigned long STEP_DELAY_MS = 500;
const int LED_ON = LOW;     // 켜짐
const int LED_OFF = HIGH;   // 꺼짐

void setup() {
  for (size_t i = 0; i < LED_COUNT; i++) {
    pinMode(LED_PINS[i], OUTPUT);
    digitalWrite(LED_PINS[i], LED_OFF);   // 처음에는 모두 끄기
  }
}

void loop() {
  for (size_t i = 0; i < LED_COUNT; i++) {
    digitalWrite(LED_PINS[i], LED_ON);    // 켜기
    delay(STEP_DELAY_MS);
    digitalWrite(LED_PINS[i], LED_OFF);   // 끄기
  }
}

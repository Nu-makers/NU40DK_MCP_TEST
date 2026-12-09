// neopixel: WS2812(NeoPixel) LED 8개에 무지개 색을 흘려 보냅니다.
// 필요한 라이브러리: "Adafruit NeoPixel"
// 배선:
//   DIN(DI) → 42번 핀 (P1.10)   (선 중간에 330Ω 저항을 넣으면 더 안전)
//   5V(+)   → VBUS (USB 5V)    ← LED 가 많으면 외부 5V 전원
//   GND     → GND
// [주의] LED 1개가 최대 60mA. 밝기를 낮게(아래 30) 쓰고, 8개 넘으면 외부 전원을 쓰세요.
// 데이터 신호는 3.3V 라서 대부분 동작하지만, 안 되면 LED 전원을 3V3 로 낮춰 보세요(짧은 스트립).
#include <Adafruit_TinyUSB.h>
#include <Adafruit_NeoPixel.h>

const int LED_PIN = 42;
const int LED_COUNT = 8;

Adafruit_NeoPixel strip(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);

void setup() {
  strip.begin();
  strip.setBrightness(30);   // 0~255, 낮게 시작!
  strip.show();              // 모두 끄기
}

void loop() {
  // 무지개 색 돌리기
  for (long hue = 0; hue < 65536; hue += 512) {
    for (int i = 0; i < LED_COUNT; i++) {
      long h = hue + (i * 65536L / LED_COUNT);
      strip.setPixelColor(i, strip.gamma32(strip.ColorHSV(h)));
    }
    strip.show();
    delay(20);
  }
}

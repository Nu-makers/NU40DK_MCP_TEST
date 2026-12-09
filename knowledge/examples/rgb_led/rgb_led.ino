// rgb_led: RGB LED 모듈(KY-016)로 여러 가지 색을 만듭니다.
// 배선 (KY-016, 공통 캐소드):
//   R → 42번 핀,  G → 43번 핀,  B → 40번 핀,  - → GND
// (KY-016 은 저항이 모듈에 붙어 있습니다. 낱개 RGB LED 는 색마다 1kΩ 저항을 다세요)
// 공통 애노드 LED 라면 COMMON_ANODE 를 true 로 바꾸고 공통 핀을 3V3 에 연결하세요.
#include <Adafruit_TinyUSB.h>

const int PIN_R = 42;
const int PIN_G = 43;
const int PIN_B = 40;
const bool COMMON_ANODE = false;

// 0~255 밝기로 색 만들기
void setColor(int r, int g, int b) {
  if (COMMON_ANODE) { r = 255 - r; g = 255 - g; b = 255 - b; }
  analogWrite(PIN_R, r);
  analogWrite(PIN_G, g);
  analogWrite(PIN_B, b);
}

void setup() {
  pinMode(PIN_R, OUTPUT);
  pinMode(PIN_G, OUTPUT);
  pinMode(PIN_B, OUTPUT);
}

void loop() {
  setColor(255, 0, 0);   delay(700);   // 빨강
  setColor(0, 255, 0);   delay(700);   // 초록
  setColor(0, 0, 255);   delay(700);   // 파랑
  setColor(255, 255, 0); delay(700);   // 노랑
  setColor(0, 255, 255); delay(700);   // 하늘
  setColor(255, 0, 255); delay(700);   // 보라
  setColor(255, 255, 255); delay(700); // 흰색
  setColor(0, 0, 0);     delay(700);   // 끄기
}

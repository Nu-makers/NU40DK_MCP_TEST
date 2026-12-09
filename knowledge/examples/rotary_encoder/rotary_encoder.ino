// rotary_encoder: 로터리 엔코더(KY-040)를 돌리면 숫자가 늘고 줄어듭니다. 누르면 0으로.
// 라이브러리: RotaryEncoder (NU40DK 코어에 내장 - nRF52 하드웨어 QDEC 사용)
// 배선 (KY-040):
//   CLK → 42번 핀 (엔코더 A상)   ← SPI 의 CLK 가 아닙니다!
//   DT  → 43번 핀 (엔코더 B상)
//   SW  → 40번 핀 (버튼, 누르면 LOW)
//   +   → 3V3
//   GND → GND
// 돌리는 방향이 반대면 CLK 와 DT 선을 바꾸세요.
#include <Adafruit_TinyUSB.h>
#include <RotaryEncoder.h>

const int PIN_CLK = 42;
const int PIN_DT  = 43;
const int PIN_SW  = 40;

long position = 0;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  pinMode(PIN_SW, INPUT_PULLUP);
  RotaryEncoder.begin(PIN_CLK, PIN_DT);   // 하드웨어 엔코더 설정
  RotaryEncoder.start();
  Serial.println("엔코더를 돌려 보세요");
}

void loop() {
  int step = RotaryEncoder.read();        // 지난번 이후 움직인 칸 수 (+/-)
  if (step != 0) {
    position += step;
    Serial.print(step > 0 ? "오른쪽  " : "왼쪽    ");
    Serial.println(position);
  }
  if (digitalRead(PIN_SW) == LOW) {       // 버튼 누름
    position = 0;
    Serial.println("초기화: 0");
    delay(300);
  }
  delay(5);
}

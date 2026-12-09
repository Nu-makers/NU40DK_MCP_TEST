// joystick: 조이스틱(KY-023)의 X, Y 위치와 버튼을 읽습니다.
// 배선 (KY-023):
//   +5V(VCC) → 3V3   ← 5V 가 아니라 3V3 에 연결! (아날로그 입력 보호)
//   GND      → GND
//   VRx      → A1 (3번 핀)
//   VRy      → A2 (4번 핀)
//   SW       → 42번 핀 (누르면 LOW)
#include <Adafruit_TinyUSB.h>

const int X_PIN = A1;
const int Y_PIN = A2;
const int SW_PIN = 42;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  analogReference(AR_VDD4);         // 0~3.3V → 0~1023
  pinMode(SW_PIN, INPUT_PULLUP);    // 버튼은 풀업 사용
}

void loop() {
  int x = analogRead(X_PIN);        // 가운데 약 512
  int y = analogRead(Y_PIN);
  bool pressed = digitalRead(SW_PIN) == LOW;

  Serial.print("X: ");
  Serial.print(x);
  Serial.print("  Y: ");
  Serial.print(y);
  Serial.print("  버튼: ");
  Serial.print(pressed ? "눌림" : "-");

  // 방향 판단 (가운데에서 많이 벗어나면)
  if (x < 200) Serial.print("  ← 왼쪽");
  else if (x > 800) Serial.print("  → 오른쪽");
  if (y < 200) Serial.print("  ↑ 위");
  else if (y > 800) Serial.print("  ↓ 아래");
  Serial.println();
  delay(100);
}

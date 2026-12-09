// sound_sensor: 소리 감지 센서(KY-037 큰 마이크 / KY-038 작은 마이크)로 소리 크기를 읽습니다.
// 배선:
//   AO → A1 (3번 핀)   소리 크기(아날로그)
//   DO → 42번 핀       기준보다 크면 HIGH (모듈 가변저항으로 기준 조절)
//   +  → 3V3           ← 5V 가 아니라 3V3! (AO 가 3.3V 를 넘지 않게)
//   G  → GND
// 손뼉을 치면 LED1 이 켜집니다.
#include <Adafruit_TinyUSB.h>

const int AO_PIN = A1;
const int DO_PIN = 42;

void setup() {
  Serial.begin(115200);
  analogReference(AR_VDD4);
  pinMode(DO_PIN, INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  // 20ms 동안 가장 큰 값과 작은 값의 차이 = 소리 크기
  int maxV = 0, minV = 1023;
  unsigned long start = millis();
  while (millis() - start < 20) {
    int v = analogRead(AO_PIN);
    if (v > maxV) maxV = v;
    if (v < minV) minV = v;
  }
  int level = maxV - minV;
  bool loud = digitalRead(DO_PIN) == HIGH;

  digitalWrite(LED_BUILTIN, (loud || level > 100) ? LOW : HIGH);   // 온보드 LED: LOW = 켜짐
  Serial.print("소리 크기: ");
  Serial.print(level);
  Serial.print("  DO: ");
  Serial.println(loud ? "큼" : "-");
  delay(30);
}

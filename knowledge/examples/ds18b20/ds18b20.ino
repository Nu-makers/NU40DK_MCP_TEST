// ds18b20: DS18B20 디지털 온도 센서(KY-001)로 온도를 읽습니다.
// 필요한 라이브러리: "OneWire", "DallasTemperature"
// 배선 (KY-001):
//   S(DQ)     → 42번 핀 (P1.10)
//   가운데(+) → 3V3
//   -         → GND
// 모듈이 아닌 낱개 센서라면 DQ 와 3V3 사이에 4.7kΩ 풀업 저항이 꼭 필요합니다.
#include <Adafruit_TinyUSB.h>
#include <OneWire.h>
#include <DallasTemperature.h>

const int ONE_WIRE_PIN = 42;

OneWire oneWire(ONE_WIRE_PIN);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  sensors.begin();
  Serial.print("찾은 센서 수: ");
  Serial.println(sensors.getDeviceCount());
}

void loop() {
  sensors.requestTemperatures();          // 측정 시작
  float t = sensors.getTempCByIndex(0);   // 첫 번째 센서의 온도
  if (t == DEVICE_DISCONNECTED_C) {
    Serial.println("센서 없음: 배선과 풀업 저항을 확인하세요.");
  } else {
    Serial.print("온도: ");
    Serial.print(t, 2);
    Serial.println(" °C");
  }
  delay(1000);
}

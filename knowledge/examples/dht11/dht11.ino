// dht11: DHT11 온습도 센서(KY-015)로 온도와 습도를 2초마다 출력합니다.
// 필요한 라이브러리: "DHT sensor library" (+ "Adafruit Unified Sensor")
// 배선 (KY-015):
//   S(신호)    → 42번 핀 (P1.10)
//   가운데(+)  → 3V3
//   -          → GND
// DHT22 를 쓰면 DHTTYPE 을 DHT22 로 바꾸세요.
#include <Adafruit_TinyUSB.h>
#include <DHT.h>

#define DHTPIN 42
#define DHTTYPE DHT11

DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  dht.begin();
  Serial.println("DHT11 시작");
}

void loop() {
  delay(2000);                        // DHT11 은 1초에 한 번 이하로 읽어야 합니다
  float h = dht.readHumidity();       // 습도 (%)
  float t = dht.readTemperature();    // 온도 (°C)
  if (isnan(h) || isnan(t)) {
    Serial.println("읽기 실패: 배선(S→42, +→3V3, -→GND)을 확인하세요.");
    return;
  }
  Serial.print("온도: ");
  Serial.print(t, 1);
  Serial.print(" °C   습도: ");
  Serial.print(h, 0);
  Serial.println(" %");
}

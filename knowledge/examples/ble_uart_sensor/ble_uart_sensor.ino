// ble_uart_sensor: 조도 센서(또는 가변저항) 값을 블루투스(BLE UART)로 스마트폰에 보냅니다.
// 라이브러리: Bluefruit52Lib (NU40DK 코어에 내장, 설치 필요 없음)
// 배선 (KY-018 조도 센서):  S → A1(3번 핀),  가운데(+) → 3V3,  - → GND
// 스마트폰: "nRF Connect" 또는 "Bluefruit Connect" 앱 → "NU40-Sensor" 연결
//           → UART(Nordic UART Service) 의 TX 알림(Notify)을 켜면 값이 1초마다 보입니다.
// 앱에서 글자를 보내면 시리얼 모니터에 출력됩니다.
#include <Adafruit_TinyUSB.h>
#include <bluefruit.h>

const int SENSOR_PIN = A1;

BLEUart bleuart;   // 블루투스 UART 서비스
BLEDis  bledis;    // 기기 정보 서비스

void startAdv() {
  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addTxPower();
  Bluefruit.Advertising.addService(bleuart);
  Bluefruit.ScanResponse.addName();               // 이름은 스캔 응답에 넣기
  Bluefruit.Advertising.restartOnDisconnect(true); // 연결이 끊기면 다시 광고
  Bluefruit.Advertising.setInterval(32, 244);
  Bluefruit.Advertising.setFastTimeout(30);
  Bluefruit.Advertising.start(0);                 // 0 = 계속 광고
}

void setup() {
  Serial.begin(115200);
  analogReference(AR_VDD4);

  // 온보드 LED 4개 끄기 (NU40DK LED 는 HIGH = 꺼짐, 부팅 직후에는 켜져 있을 수 있음)
  for (int p = PIN_LED1; p <= PIN_LED4; p++) { pinMode(p, OUTPUT); digitalWrite(p, HIGH); }

  Bluefruit.begin();
  Bluefruit.autoConnLed(false);       // 연결 표시 LED 자동 제어 끄기 (NU40DK 는 LED 논리가 반대)
  Bluefruit.setTxPower(4);
  Bluefruit.setName("NU40-Sensor");   // 스마트폰에 보일 이름 (반마다 다르게!)

  bledis.setManufacturer("NUCODE");
  bledis.setModel("NU40DK");
  bledis.begin();

  bleuart.begin();
  startAdv();
  Serial.println("BLE 광고 시작: NU40-Sensor");
}

void loop() {
  // 1초마다 센서 값 보내기
  static unsigned long last = 0;
  if (millis() - last >= 1000) {
    last = millis();
    int value = analogRead(SENSOR_PIN);
    if (Bluefruit.connected() && bleuart.notifyEnabled()) {
      bleuart.print("light=");
      bleuart.println(value);
    }
    Serial.print("light=");
    Serial.println(value);
  }

  // 스마트폰에서 받은 글자 출력
  while (bleuart.available()) {
    char c = (char)bleuart.read();
    Serial.write(c);
  }
}

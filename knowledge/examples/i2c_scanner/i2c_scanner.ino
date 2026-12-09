// i2c_scanner: I2C 버스에 연결된 장치의 주소를 모두 찾아 출력합니다.
// 처음 보는 I2C 센서를 연결했을 때 가장 먼저 실행하세요!
// 배선: 센서 SDA → 26번(P0.26),  SCL → 27번(P0.27),  VCC → 3V3,  GND → GND
//       (Qwiic 커넥터가 있는 센서는 Qwiic 케이블만 꽂으면 됩니다)
// [참고] 0x6A 는 보드에 붙어 있는 충전 IC(BQ25186)라 센서가 없어도 항상 보입니다.
//        보드에 풀업 저항도 이미 있어 센서 쪽 풀업은 따로 필요 없습니다.
// 시리얼 모니터 속도: 115200
#include <Adafruit_TinyUSB.h>
#include <Wire.h>

// 자주 쓰는 주소 → 장치 이름 힌트
const char* guess(byte a) {
  switch (a) {
    case 0x23: case 0x5C: return "BH1750 조도";
    case 0x27: case 0x3F: return "LCD1602 I2C(PCF8574)";
    case 0x29: return "VL53L0X 거리";
    case 0x38: return "AHT20 온습도";
    case 0x3C: case 0x3D: return "OLED(SSD1306/SH1106)";
    case 0x40: return "INA219 / PCA9685 / HTU21D";
    case 0x44: case 0x45: return "SHT31 온습도";
    case 0x48: return "ADS1115 / TMP102";
    case 0x57: return "MAX30102 심박 / EEPROM";
    case 0x5A: return "MPR121 터치 / MLX90614";
    case 0x68: case 0x69: return "MPU6050 / DS3231 RTC";
    case 0x6A: return "BQ25186 충전 IC (NU40DK 온보드, 항상 보임 - 정상)";
    case 0x6B: return "NU-IMU(LSM6DS3TR-C, 0x6B 설정)";
    case 0x76: case 0x77: return "BME280 / BMP280";
    default: return "?  (i2c_lookup 도구로 검색)";
  }
}

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  Wire.begin();   // SDA=26, SCL=27 (기본 핀)
  Serial.println("I2C 스캐너 시작");
}

void loop() {
  int found = 0;
  Serial.println("--- 검색 중 ---");
  for (byte addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {          // 0 = 응답 있음
      Serial.print("발견: 0x");
      if (addr < 16) Serial.print("0");
      Serial.print(addr, HEX);
      Serial.print("  → ");
      Serial.println(guess(addr));
      found++;
    }
  }
  if (found == 0) {
    Serial.println("장치 없음: 온보드 충전 IC(0x6A)도 안 보이면 26/27번 핀이 다른 곳(GND 등)에 잘못 연결되지 않았는지 확인하세요.");
  } else if (found == 1) {
    Serial.println("(0x6A 하나만 보이면 온보드 충전 IC 만 있는 것입니다. 센서 배선을 확인하세요.)");
  }
  delay(3000);   // 3초마다 다시 검색
}

// oled_hello: 0.96인치 OLED(SSD1306, 128x64, I2C)에 글자와 숫자를 표시합니다.
// 필요한 라이브러리: "Adafruit SSD1306" (+ "Adafruit GFX Library")
// 배선:
//   VCC → 3V3,  GND → GND,  SDA → 26번(P0.26),  SCL → 27번(P0.27)
//   (Qwiic 커넥터 OLED 는 케이블만 꽂으면 됩니다)
// 화면이 안 나오면 i2c_scanner 로 주소(0x3C 또는 0x3D)를 확인하세요.
// 1.3인치 OLED 는 대부분 SH1106 칩이라 "Adafruit SH110X" 라이브러리를 써야 합니다.
#include <Adafruit_TinyUSB.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_ADDR 0x3C

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);   // -1 = 리셋 핀 없음

void setup() {
  Serial.begin(115200);
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("OLED 를 찾지 못했습니다. 배선과 주소를 확인하세요.");
    while (true) delay(100);
  }
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.println("Hello");
  display.println("NU40DK!");
  display.display();      // 화면에 실제로 보내기
  delay(1500);
}

void loop() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("NU40DK OLED test");
  display.setTextSize(3);
  display.setCursor(0, 24);
  display.print(millis() / 1000);   // 켜진 뒤 지난 초
  display.print("s");
  display.display();
  delay(200);
}

// board_selftest: NU40DK 보드 자가 점검 (강사용 · 수업 전 보드 전수 점검)
//
// [준비] 센서·점퍼선을 모두 뺀 보드만 USB로 연결하세요. (헤더 핀을 잠깐씩 LOW로 구동합니다)
// [자동 점검] 칩·부트로더 설정, 헤더 GPIO 풀업/풀다운, 이웃 핀 납땜 브리지,
//             I2C 충전 IC(BQ25186, 0x6A)와 레지스터 기본값, 배터리 전압(A0), 버튼 초기 상태
// [눈으로 점검] LED 극성 (LED1에만 LOW를 씀 → 켜진 LED가 1개면 정상), 버튼 S1~S4 눌러 보기
// [시리얼 명령] r = 결과 다시 보기, b = 버튼 누른 횟수, l = LED 1→4 차례로 켜기
// 시리얼 모니터(115200)를 열 때마다 결과를 다시 보여 줍니다.
#include <Adafruit_TinyUSB.h>  // USB 연결 유지 + Serial 사용에 필요 (지우지 마세요)
#include <Wire.h>

// ---- pinmap.json에서 생성 (status = free/caution 인 헤더 GPIO, A0(2번) 제외) ----
const uint8_t GPIO_PINS[] = {3, 4, 5, 6, 7, 8, 9, 10, 17, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47};
const char* const GPIO_HDR[] = {"L2", "L4", "R15", "R14", "R12", "R11", "R10", "R9", "L17", "L20", "L21", "L22", "L23", "L24", "R7", "R6", "L5", "L6", "L7", "L9", "R27", "R28", "R29", "R30", "R31", "L29", "L28", "L27", "R26", "R25", "R24", "R23", "R22", "R21", "R20", "R19"};
// 헤더에서 바로 옆에 붙어 있는 GPIO 쌍 (납땜 브리지 검사용)
const uint8_t PAIRS[][2] = {{4, 28}, {6, 5}, {8, 7}, {9, 8}, {10, 9}, {19, 20}, {20, 21}, {21, 22}, {22, 23}, {27, 26}, {28, 29}, {29, 30}, {32, 33}, {33, 34}, {34, 35}, {35, 36}, {38, 37}, {39, 38}, {40, 32}, {41, 40}, {42, 41}, {43, 42}, {44, 43}, {45, 44}, {46, 45}, {47, 46}};
const int N_GPIO = sizeof(GPIO_PINS) / sizeof(GPIO_PINS[0]);
const int N_PAIRS = sizeof(PAIRS) / sizeof(PAIRS[0]);

const uint8_t LEDS[4] = {PIN_LED1, PIN_LED2, PIN_LED3, PIN_LED4};          // 13, 14, 15, 16
const uint8_t BTNS[4] = {PIN_BUTTON1, PIN_BUTTON2, PIN_BUTTON3, PIN_BUTTON4};  // 11, 12, 24, 25
const char* const BTN_NAMES[4] = {"S1(11)", "S2(12)", "S3(24)", "S4(25)"};

const uint8_t BQ25186 = 0x6A;  // 충전 IC (I2C 26=SDA, 27=SCL)

String report;
int nPass = 0, nWarn = 0, nFail = 0;
uint16_t pressCount[4] = {0, 0, 0, 0};
bool lastPressed[4] = {false, false, false, false};
uint32_t lastChange[4] = {0, 0, 0, 0};
bool wasConnected = false;

void add(const char* level, const String& item, const String& msg) {
  report += "["; report += level; report += "] "; report += item; report += ": "; report += msg; report += "\n";
  if (!strcmp(level, "PASS")) nPass++;
  else if (!strcmp(level, "WARN")) nWarn++;
  else if (!strcmp(level, "FAIL")) nFail++;
}

String hex(uint32_t v, int digits) {
  String s = String(v, HEX);
  s.toUpperCase();
  while ((int)s.length() < digits) s = "0" + s;
  return "0x" + s;
}

int hdrIndex(uint8_t pin) {
  for (int i = 0; i < N_GPIO; i++) if (GPIO_PINS[i] == pin) return i;
  return -1;
}

String pinLabel(uint8_t pin) {
  int i = hdrIndex(pin);
  return String(pin) + "(" + (i >= 0 ? GPIO_HDR[i] : "?") + ")";
}

// ---------------- 1. 칩·부트로더 설정 ----------------
void testChip() {
  uint32_t part = NRF_FICR->INFO.PART;
  uint32_t var = NRF_FICR->INFO.VARIANT;
  char vs[5] = {(char)(var >> 24), (char)(var >> 16), (char)(var >> 8), (char)var, 0};
  String info = "nRF" + String(part, HEX) + " " + vs + ", Flash " + String(NRF_FICR->INFO.FLASH) + "KB, RAM " + String(NRF_FICR->INFO.RAM) + "KB";
  add(part == 0x52840 ? "PASS" : "FAIL", "칩", info);

  uint32_t bl = NRF_UICR->NRFFW[0];
  add(bl == 0xF4000 ? "PASS" : "WARN", "부트로더 주소(UICR)", hex(bl, 5) + (bl == 0xF4000 ? " (Adafruit 부트로더 위치)" : " (예상 0xF4000)"));

  uint32_t rst = NRF_UICR->PSELRESET[0];
  bool rstOn = !(rst & 0x80000000UL) && (rst & 0x1F) == 18 && ((rst >> 5) & 1) == 0;
  add(rstOn ? "PASS" : "WARN", "RESET 핀(UICR)", rstOn ? "P0.18 = RESET 버튼 (18번 핀은 GPIO로 못 씀)" : "PSELRESET=" + hex(rst, 8) + " (P0.18 리셋 미설정)");

  uint32_t nfc = NRF_UICR->NFCPINS;
  add("INFO", "NFC 핀 9/10(UICR)", (nfc & 1) ? "NFC 안테나 모드 (9, 10번을 GPIO로 쓰면 안 됨)" : "GPIO 모드 (9, 10번을 일반 핀으로 사용 가능)");
}

// ---------------- 2. 헤더 GPIO ----------------
// 풀업/풀다운을 걸어 읽고, 풀을 끈 직후 값이 유지되는지 봐서 외부 연결(GND·3V3·풀업)을 찾는다.
void testGpio() {
  String bad = "";
  String extUp = "";
  for (int i = 0; i < N_GPIO; i++) {
    uint8_t p = GPIO_PINS[i];
    pinMode(p, INPUT_PULLUP);   delayMicroseconds(50); int up = digitalRead(p);
    pinMode(p, INPUT);          delayMicroseconds(20); int upFloat = digitalRead(p);
    pinMode(p, INPUT_PULLDOWN); delayMicroseconds(50); int down = digitalRead(p);
    pinMode(p, INPUT);          delayMicroseconds(20); int downFloat = digitalRead(p);
    pinMode(p, INPUT);
    bool isI2c = (p == PIN_WIRE_SDA || p == PIN_WIRE_SCL);
    if (up == LOW) bad += " " + pinLabel(p) + "=GND에 붙음";
    else if (down == HIGH && !isI2c) bad += " " + pinLabel(p) + "=3V3에 붙음";
    else if (downFloat == HIGH) {
      if (isI2c) extUp += " " + pinLabel(p);
      else bad += " " + pinLabel(p) + "=외부 풀업/연결";
    } else if (upFloat == LOW) bad += " " + pinLabel(p) + "=외부 풀다운/연결";
  }
  if (bad.length()) add("FAIL", "헤더 GPIO " + String(N_GPIO) + "개", "이상:" + bad + " (센서·선을 뺐는지 확인)");
  else add("PASS", "헤더 GPIO " + String(N_GPIO) + "개", "풀업/풀다운 정상, GND·3V3 단락 없음");
  add(extUp.indexOf("26") >= 0 && extUp.indexOf("27") >= 0 ? "PASS" : "WARN", "I2C 풀업 저항", extUp.length() ? "외부 풀업 확인:" + extUp : "26/27번에서 외부 풀업을 찾지 못함");
}

void testBridges() {
  String bad = "";
  for (int i = 0; i < N_PAIRS; i++) {
    for (int dir = 0; dir < 2; dir++) {
      uint8_t drive = PAIRS[i][dir], sense = PAIRS[i][1 - dir];
      pinMode(sense, INPUT_PULLUP);
      pinMode(drive, OUTPUT);
      digitalWrite(drive, LOW);
      delayMicroseconds(30);
      int v = digitalRead(sense);
      pinMode(drive, INPUT);
      pinMode(sense, INPUT);
      if (v == LOW) {
        bad += " " + pinLabel(PAIRS[i][0]) + "-" + pinLabel(PAIRS[i][1]);
        break;
      }
    }
  }
  if (bad.length()) add("FAIL", "이웃 핀 브리지 " + String(N_PAIRS) + "쌍", "붙어 있음:" + bad + " (납땜 확인)");
  else add("PASS", "이웃 핀 브리지 " + String(N_PAIRS) + "쌍", "붙은 핀 없음");
}

// ---------------- 3. I2C · 충전 IC ----------------
int readReg(uint8_t reg) {
  Wire.beginTransmission(BQ25186);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(BQ25186, (uint8_t)1) != 1) return -1;
  return Wire.read();
}

void testI2c() {
  Wire.begin();
  String found = "";
  bool charger = false;
  int others = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      found += " " + hex(a, 2);
      if (a == BQ25186) charger = true;
      else others++;
    }
  }
  add(charger ? "PASS" : "FAIL", "I2C 충전 IC 0x6A", charger ? "응답함 (I2C 버스 정상)" : "응답 없음 (26/27 핀·충전 IC 확인)");
  if (others) add("WARN", "I2C 다른 장치", "발견:" + found + " (센서가 연결되어 있나요?)");
  if (!charger) return;

  // TI BQ25186 데이터시트 기본값 (knowledge/board/power.md)
  struct { uint8_t reg; const char* name; uint8_t def; } regs[] = {
    {0x03, "VBAT_CTRL", 0x46}, {0x04, "ICHG_CTRL", 0x05}, {0x07, "IC_CTRL", 0x84}, {0x08, "TMR_ILIM", 0x4D},
  };
  String dump = "", diff = "";
  for (auto& r : regs) {
    int v = readReg(r.reg);
    dump += String(" ") + r.name + "=" + (v < 0 ? String("?") : hex(v, 2));
    if (v != r.def) diff += String(" ") + r.name + "(기본 " + hex(r.def, 2) + ")";
  }
  add(diff.length() ? "WARN" : "PASS", "충전 IC 레지스터", dump + (diff.length() ? " / 기본값과 다름:" + diff : " (기본값)"));

  int stat0 = readReg(0x00), stat1 = readReg(0x01);
  const char* chg[] = {"충전 안 함", "정전류 충전", "정전압 충전", "충전 완료"};
  add("INFO", "충전 상태", String("STAT0=") + hex(stat0, 2) + " STAT1=" + hex(stat1, 2) + " → " + (stat0 >= 0 ? chg[(stat0 >> 5) & 3] : "?"));
}

// ---------------- 4. 배터리 전압 ----------------
void testBattery() {
  analogReference(AR_DEFAULT);  // 내부 3.6V 기준, 10비트
  analogReadResolution(10);
  delay(5);
  long a0 = 0, a7 = 0;
  for (int i = 0; i < 8; i++) { a0 += analogRead(A0); a7 += analogRead(A7); delay(2); }
  a0 /= 8; a7 /= 8;
  float vBat = a0 * 3.6 / 1023.0 * 1.47;
  float vA7 = a7 * 3.6 / 1023.0 * 1.47;
  String msg = "A0 raw=" + String(a0) + " → " + String(vBat, 2) + "V (식: raw×3.6/1023×1.47) · 비교: PIN_VBAT(A7) → " + String(vA7, 2) + "V";
  if (a0 < 30) add("WARN", "배터리 전압(A0)", msg + " / A0이 0V 근처: 배터리 분압(SB14) 확인");
  else add("PASS", "배터리 전압(A0)", msg);
}

// ---------------- 5. 버튼 초기 상태 ----------------
void testButtons() {
  String stuck = "";
  for (int i = 0; i < 4; i++) {
    pinMode(BTNS[i], INPUT_PULLUP);
    delay(2);
    if (digitalRead(BTNS[i]) == LOW) stuck += String(" ") + BTN_NAMES[i];
  }
  if (stuck.length()) add("WARN", "버튼 초기 상태", "눌린 상태:" + stuck + " (누르고 있지 않다면 고장)");
  else add("PASS", "버튼 초기 상태", "4개 모두 떼어진 상태(HIGH)");
}

void runTests() {
  report = ""; nPass = nWarn = nFail = 0;
  testChip();
  testGpio();      // Wire.begin() 전에: 26/27 외부 풀업 확인
  testBridges();
  testI2c();
  testBattery();
  testButtons();
}

void printReport() {
  Serial.println();
  Serial.println("===== NU40DK SELFTEST =====");
  Serial.print(report);
  Serial.println("[LOOK] LED 극성: 지금 LED1(13번)에만 LOW를 썼습니다. 켜진 LED가 1개면 LOW=켜짐(정상), 3개면 반대입니다.");
  Serial.println("[LOOK] 버튼 S1~S4를 하나씩 눌러 보세요. 누를 때마다 [BTN] 줄이 나옵니다. (명령: r 결과, b 버튼, l LED)");
  Serial.print("SELFTEST SUMMARY: PASS "); Serial.print(nPass);
  Serial.print(" / WARN "); Serial.print(nWarn);
  Serial.print(" / FAIL "); Serial.println(nFail);
}

void ledPolarityPattern() {
  for (int i = 0; i < 4; i++) { pinMode(LEDS[i], OUTPUT); digitalWrite(LEDS[i], i == 0 ? LOW : HIGH); }
}

void setup() {
  Serial.begin(115200);
  ledPolarityPattern();
  runTests();
  ledPolarityPattern();
}

void loop() {
  bool connected = Serial;  // 시리얼 모니터가 포트를 열면 true
  if (connected && !wasConnected) { delay(200); printReport(); }
  wasConnected = connected;

  for (int i = 0; i < 4; i++) {
    bool pressed = digitalRead(BTNS[i]) == LOW;
    if (pressed != lastPressed[i] && millis() - lastChange[i] > 30) {
      lastChange[i] = millis();
      lastPressed[i] = pressed;
      if (pressed) {
        pressCount[i]++;
        Serial.print("[BTN] "); Serial.print(BTN_NAMES[i]); Serial.print(" 눌림 (");
        Serial.print(pressCount[i]); Serial.println("번째)");
      }
    }
  }

  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'r') printReport();
    else if (c == 'b') {
      Serial.print("BUTTONS:");
      for (int i = 0; i < 4; i++) { Serial.print(" "); Serial.print(BTN_NAMES[i]); Serial.print("="); Serial.print(pressCount[i]); }
      Serial.println();
    } else if (c == 'l') {
      for (int i = 0; i < 4; i++) {
        for (int j = 0; j < 4; j++) digitalWrite(LEDS[j], j == i ? LOW : HIGH);
        Serial.print("[LED] LED"); Serial.print(i + 1); Serial.print("("); Serial.print(LEDS[i]); Serial.println(") 켜짐 = LOW");
        delay(700);
      }
      ledPolarityPattern();
    }
  }
}

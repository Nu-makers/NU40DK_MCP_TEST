// wiring-check 단위 테스트 (빌드 결과 dist/를 사용). 실행: npm test
import { test } from "node:test";
import assert from "node:assert/strict";

const { analyzeWiring, formatWiringReport, stripCode } = await import(new URL("../dist/core/wiring-check.js", import.meta.url));
const { parseCompileErrors, classifyUpload } = await import(new URL("../dist/core/arduino.js", import.meta.url));

const row = (r, pin) => r.rows.find((x) => x.pin === pin);

test("금지 핀(크리스털 0/1, RESET 18) 사용은 오류", () => {
  const r = analyzeWiring(`void setup(){ pinMode(0, OUTPUT); digitalWrite(18, HIGH); }\nvoid loop(){}`);
  assert.equal(r.pass, false);
  assert.equal(row(r, 0).level, "error");
  assert.equal(row(r, 18).level, "error");
});

test("ADC가 아닌 핀의 analogRead는 오류 (+ Uno 습관 안내)", () => {
  const r = analyzeWiring(`void loop(){ int a = analogRead(7); int b = analogRead(A1); int c = analogRead(13); }`);
  assert.equal(r.pass, false);
  assert.equal(row(r, 7).level, "error");
  assert.match(row(r, 7).messages.join(" "), /analogRead\(A7\)/);
  assert.equal(row(r, 13).level, "error", "LED 핀은 ADC 아님");
  assert.equal(row(r, 3).level, "ok", "A1 = 3번은 ADC 가능");
});

test("Uno 습관: SDA/SCL을 A4/A5로 정의하면 오류", () => {
  const r = analyzeWiring(`#include <Wire.h>\n#define SDA_PIN A4\n#define SCL_PIN A5\nvoid setup(){ Wire.begin(); }\nvoid loop(){}`);
  assert.equal(r.pass, false);
  assert.equal(row(r, 28).level, "error");
  assert.equal(row(r, 29).level, "error");
  assert.match(row(r, 28).messages.join(" "), /SDA=26/);
});

test("Uno 습관: Wire 사용 중 A4를 일반 핀으로 쓰면 경고", () => {
  const r = analyzeWiring(`#include <Wire.h>\nvoid setup(){ Wire.begin(); }\nvoid loop(){ int v = analogRead(A4); }`);
  assert.equal(r.pass, true);
  assert.equal(row(r, 28).level, "warn");
  assert.equal(row(r, 26).level, "ok", "Wire SDA 기본 핀");
});

test("학생 배선: SDA를 A4에 꽂았다고 하면 오류", () => {
  const r = analyzeWiring(`#include <Wire.h>\nvoid setup(){ Wire.begin(); }\nvoid loop(){}`, [{ pin: "A4", role: "SDA" }]);
  assert.equal(r.pass, false);
  assert.equal(row(r, 28).level, "error");
});

test("ESP32식 Wire.begin(sda, scl)은 오류", () => {
  const r = analyzeWiring(`#include <Wire.h>\nvoid setup(){ Wire.begin(21, 22); }\nvoid loop(){}`);
  assert.equal(r.pass, false);
});

test("깨끗한 스케치는 PASS (LED, 버튼, 아날로그)", () => {
  const code = `
const int LED_PIN = LED_BUILTIN;   // 13
const int BTN = PIN_BUTTON1;       // 11
void setup() {
  pinMode(LED_PIN, OUTPUT);
  pinMode(BTN, INPUT_PULLUP);
}
void loop() {
  int v = analogRead(A1);
  digitalWrite(LED_PIN, digitalRead(BTN) == LOW ? HIGH : LOW);
  delay(v / 10);
}`;
  const r = analyzeWiring(code);
  assert.equal(r.pass, true, formatWiringReport(r));
  assert.equal(r.warnings, 0, formatWiringReport(r));
  assert.equal(row(r, 13).level, "ok");
  assert.equal(row(r, 11).level, "ok");
  assert.equal(row(r, 3).level, "ok");
});

test("#define / const / 배열 이름을 핀 번호로 해석", () => {
  const code = `
#define LED_PIN 5
const int SENSOR = A1;
static const uint8_t OUTS[] = {32, 33};
const int trig = 35, echo = 36;
void setup() {
  pinMode(LED_PIN, OUTPUT);
  for (int i = 0; i < 2; i++) pinMode(OUTS[i], OUTPUT);
  pinMode(trig, OUTPUT); pinMode(echo, INPUT);
}
void loop() { analogRead(SENSOR); }`;
  const r = analyzeWiring(code);
  assert.equal(r.pass, true, formatWiringReport(r));
  for (const p of [5, 3, 32, 33, 35, 36]) assert.ok(row(r, p), `핀 ${p} 해석`);
  assert.equal(row(r, 5).uses[0].includes("LED_PIN"), true);
  assert.equal(row(r, 0), undefined, "for 루프 변수 i=0을 0번 핀으로 오해하지 않음");
});

test("13번(LED)을 외부 입력으로, 버튼 핀을 OUTPUT으로 쓰면 오류", () => {
  const r = analyzeWiring(`void setup(){ pinMode(13, INPUT); pinMode(PIN_BUTTON2, OUTPUT); }\nvoid loop(){ digitalRead(13); }`);
  assert.equal(r.pass, false);
  assert.equal(row(r, 13).level, "error");
  assert.equal(row(r, 12).level, "error");
});

test("없는 핀 번호(>47)와 모르는 핀 이름은 오류", () => {
  const r = analyzeWiring(`void setup(){ pinMode(52, OUTPUT); pinMode(A9, INPUT); pinMode(MY_PIN, OUTPUT); }\nvoid loop(){}`);
  assert.equal(r.pass, false);
  assert.equal(row(r, 52).level, "error");
  assert.ok(r.rows.some((x) => x.pin === null && /A9/.test(x.label)));
  assert.ok(r.rows.some((x) => x.pin === null && /MY_PIN/.test(x.label)));
});

test("같은 핀에 다른 역할/이름 → 경고, 주의 핀(NFC) → 경고", () => {
  const r = analyzeWiring(`#define LED 5\n#define BUZZER 5\nDHT dht(9, DHT11);\nvoid setup(){ pinMode(LED, OUTPUT); tone(BUZZER, 440); }\nvoid loop(){}`);
  assert.equal(r.pass, true);
  assert.equal(row(r, 5).level, "warn");
  assert.equal(row(r, 9).level, "warn");
});

test("Wire 사용 중 I2C 핀을 GPIO로 쓰면 경고", () => {
  const r = analyzeWiring(`#include <Wire.h>\nvoid setup(){ Wire.begin(); pinMode(26, OUTPUT); }\nvoid loop(){}`);
  assert.equal(row(r, 26).level, "warn");
});

test("주석·문자열 속 코드는 무시", () => {
  const code = `// pinMode(0, OUTPUT);\n/* analogRead(7); */\nvoid setup(){ Serial.println("pinMode(1, OUTPUT)"); }\nvoid loop(){}`;
  assert.equal(stripCode(code).includes("pinMode(0"), false);
  const r = analyzeWiring(code);
  assert.equal(r.rows.length, 0);
});

test("온보드 LED에 LED_STATE_ON을 쓰면 LOW=켜짐 경고", () => {
  const r = analyzeWiring(`void setup(){ pinMode(PIN_LED1, OUTPUT); digitalWrite(PIN_LED1, LED_STATE_ON); }\nvoid loop(){}`);
  assert.equal(r.pass, true);
  assert.ok(r.notes.some((n) => n.level === "warn" && /LOW에서 켜집니다/.test(n.message)));
});

test("온보드 버튼을 INPUT(풀업 없음)으로 읽으면 경고", () => {
  const r = analyzeWiring(`void setup(){ pinMode(PIN_BUTTON1, INPUT); }\nvoid loop(){ digitalRead(PIN_BUTTON1); }`);
  assert.equal(r.pass, true);
  assert.equal(row(r, 11).level, "warn");
});

test("USB Serial 사용 시 TinyUSB include 안내", () => {
  const r = analyzeWiring(`void setup(){ Serial.begin(115200); }\nvoid loop(){}`);
  assert.ok(r.notes.some((n) => /Adafruit_TinyUSB/.test(n.message)));
  const ok = analyzeWiring(`#include <Adafruit_TinyUSB.h>\nvoid setup(){ Serial.begin(115200); }\nvoid loop(){}`);
  assert.ok(!ok.notes.some((n) => /Adafruit_TinyUSB/.test(n.message)));
});

test("컴파일 오류 줄 추출 (Windows 경로, 링크 오류)", () => {
  const log = [
    "C:\\Users\\a\\NU40-Projects\\t\\t.ino:5:3: error: 'ledPin' was not declared in this scope",
    "c:/x/ld.exe: C:\\Users\\a\\t\\t.ino:2: undefined reference to `Serial'",
    "collect2.exe: error: ld returned 1 exit status",
  ].join("\n");
  const errs = parseCompileErrors(log);
  assert.equal(errs.length, 2);
  assert.equal(errs[0].line, 5);
  assert.equal(errs[1].kind, "linker");
});

test("업로드 판정: 성공 메시지 + 'Failed to upgrade target' 없음", () => {
  assert.equal(classifyUpload("Activating new firmware\nDevice programmed.", 0), "success");
  assert.equal(classifyUpload("Device programmed.\nFailed to upgrade target. Error is: x", 0), "port_missing");
  assert.equal(classifyUpload("PermissionError(13, '액세스가 거부되었습니다.')", 1), "busy");
  assert.equal(classifyUpload("exit status 0", 0), "failed");
});

/* ---------------- 2026-12-09 보강: 오탐 줄이기 + 빠진 위험 잡기 ---------------- */

test("범위 for(for (auto pin : LEDS))는 배열의 핀으로 해석 — 공식 문서 LED 예제가 PASS", () => {
  const code = `#include <Adafruit_TinyUSB.h>
const uint8_t LEDS[] = {PIN_LED1, PIN_LED2, PIN_LED3, PIN_LED4};
void setup() {
  for (uint8_t pin : LEDS) { pinMode(pin, OUTPUT); digitalWrite(pin, HIGH); }
  for (const auto &p : {32, 33}) pinMode(p, OUTPUT);
}
void loop() { for (auto pin : LEDS) { digitalWrite(pin, LOW); delay(300); digitalWrite(pin, HIGH); } }`;
  const r = analyzeWiring(code);
  assert.equal(r.pass, true, formatWiringReport(r));
  for (const p of [13, 14, 15, 16, 32, 33]) assert.ok(row(r, p), `핀 ${p}`);
  assert.equal(r.unresolved.length, 0);
});

test("반복문 안의 위험도 잡는다: 버튼 배열을 OUTPUT, 숫자 범위 for", () => {
  const r1 = analyzeWiring(`const int BTNS[] = {11, 12};\nvoid setup(){ for (int b : BTNS) pinMode(b, OUTPUT); }\nvoid loop(){}`);
  assert.equal(r1.pass, false);
  assert.equal(row(r1, 11).level, "error");
  const r2 = analyzeWiring(`void setup(){ for (int p = 10; p <= 13; p++) pinMode(p, OUTPUT); for (int i = 0; i < 4; i++) pinMode(i + 32, OUTPUT); }\nvoid loop(){}`);
  assert.equal(row(r2, 11).level, "error", "10~13 중 11은 버튼");
  assert.equal(row(r2, 12).level, "error");
  assert.ok(row(r2, 32) && row(r2, 35), "i + 32 → 32~35");
  assert.equal(row(r2, 36), undefined);
});

test("정수 리터럴: 8진수 013 = 11, 2진수 0b1101 = 13", () => {
  const r = analyzeWiring(`void setup(){ pinMode(013, OUTPUT); pinMode(0b1101, OUTPUT); }\nvoid loop(){}`);
  assert.equal(row(r, 11).level, "error", "013은 11번(버튼)");
  assert.ok(row(r, 13));
});

test("오탐 없음: 함수형 매크로, enum, 참조 매개변수, 모르는 소문자 변수, #if 0", () => {
  const code = `#define ON(p) digitalWrite(p, LOW)
enum Pins { BUZZER = 7, FAN };
void blink(const int &pin) { digitalWrite(pin, LOW); }
void setup() {
  pinMode(BUZZER, OUTPUT);
  pinMode(FAN, OUTPUT);
  pinMode(sensorPinFromConfig, INPUT);
#if 0
  pinMode(0, OUTPUT);
#else
  pinMode(5, INPUT);
#endif
}
void loop() {}`;
  const r = analyzeWiring(code);
  assert.equal(r.pass, true, formatWiringReport(r));
  assert.ok(row(r, 7) && row(r, 8), "enum BUZZER=7, FAN=8");
  assert.equal(row(r, 0), undefined, "#if 0 안의 코드는 검사하지 않음");
  assert.ok(row(r, 5), "#else 쪽은 검사");
});

test("조건 연산자 핀은 두 쪽 모두 검사", () => {
  const r = analyzeWiring(`bool a = true;\nvoid setup(){ pinMode(a ? 11 : 32, OUTPUT); }\nvoid loop(){}`);
  assert.equal(row(r, 11).level, "error");
  assert.ok(row(r, 32));
});

test("PIN_VBAT · Serial.begin(1200) · Uno식 analogRead(3) 안내", () => {
  const r = analyzeWiring(`#include <Adafruit_TinyUSB.h>\nvoid setup(){ Serial.begin(1200); }\nvoid loop(){ Serial.println(analogRead(PIN_VBAT)); analogRead(3); }`);
  assert.equal(r.pass, true);
  const notes = r.notes.map((n) => n.message).join("\n");
  assert.match(notes, /PIN_VBAT.*A0/);
  assert.match(notes, /1200/);
  assert.match(row(r, 3).messages.join(" "), /analogRead\(A3\)/);
});

test("긴 공백 입력에도 금방 끝난다 (정규식 폭주 방지)", () => {
  const t0 = Date.now();
  analyzeWiring(`void setup(){ pinMode(x${" ".repeat(40000)}+ 1, OUTPUT); }`);
  assert.ok(Date.now() - t0 < 300, `${Date.now() - t0}ms`);
});

test("핀이 많으면 문제없는 핀은 한 줄로 묶어 짧게 보여 준다", () => {
  const pins = [3, 4, 5, 6, 7, 8, 17, 19, 20, 21, 22, 23];
  const r = analyzeWiring(`void setup(){ ${pins.map((p) => `pinMode(${p}, OUTPUT);`).join(" ")} pinMode(13, OUTPUT); }\nvoid loop(){}`);
  const txt = formatWiringReport(r);
  assert.match(txt, /문제 없는 핀 12개/);
  assert.match(txt, /\| 13 \(P0\.13/, "온보드 LED 행은 표에 남김");
});

test("arduino-cli 환경변수: TMP가 없어도 채워 넣는다 (MCP 클라이언트가 환경변수를 일부만 넘길 때 첫 컴파일 실패 방지)", async () => {
  const { cliEnv } = await import(new URL("../dist/core/arduino.js", import.meta.url));
  const env = cliEnv({ PATH: "x", TEMP: "C:\T" });
  assert.equal(env.TMP, "C:\T");
  assert.equal(env.TEMP, "C:\T");
  const env2 = cliEnv({ PATH: "x" });
  assert.ok(env2.TMP && env2.TEMP, "TMP/TEMP 모두 없어도 os.tmpdir()로 채움");
  const env3 = cliEnv({ PATH: "x", Tmp: "C:\A" });
  assert.equal(Object.keys(env3).filter((k) => k.toUpperCase() === "TMP").length, 1, "대소문자만 다른 같은 이름을 또 만들지 않음");
});

test("I2C 주소: 코드가 0x6A(보드 충전 IC)로 센서를 열면 오류, NU-IMU 0x6B는 하드웨어 설정 안내", () => {
  const imu = (open, extra = "") => `#include <Adafruit_TinyUSB.h>\n#include <Wire.h>\n#include <Adafruit_LSM6DS3TRC.h>\n${extra}Adafruit_LSM6DS3TRC imu;\nvoid setup(){ imu.${open}; }\nvoid loop(){}`;
  for (const open of ["begin_I2C(0x6A)", "begin_I2C()", "begin_I2C(IMU_ADDR)"]) {
    const r = analyzeWiring(imu(open, open.includes("IMU_ADDR") ? "#define IMU_ADDR 0x6A\n" : ""));
    assert.ok(r.notes.some((n) => n.level === "error" && /0x6A.*SDO 핀을 3V3에 연결/.test(n.message)), open);
    assert.equal(r.pass, false, open);
  }
  const ok = analyzeWiring(imu("begin_I2C(0x6B)"));
  assert.equal(ok.pass, true);
  assert.ok(ok.notes.some((n) => n.level === "info" && /SDO 핀이 3V3에 연결/.test(n.message)));
  // WHO_AM_I 값 비교(0x6A)나 충전 IC를 직접 다루는 코드는 오류가 아니다
  assert.equal(analyzeWiring(`#include <Wire.h>\nvoid setup(){ Wire.begin(); uint8_t who = 0; if (who == 0x6A) {} }\nvoid loop(){}`).pass, true);
  assert.equal(analyzeWiring(`#include <Wire.h>\n#define BQ25186_ADDR 0x6A\nvoid setup(){ Wire.begin(); Wire.beginTransmission(BQ25186_ADDR); }\nvoid loop(){}`).pass, true);
  // 보고서는 정적 검사임을 밝힌다
  assert.match(formatWiringReport(ok), /정적 검사/);
});

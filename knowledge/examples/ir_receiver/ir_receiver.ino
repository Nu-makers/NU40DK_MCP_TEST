// ir_receiver: 적외선 리모컨 버튼 코드를 읽어 출력합니다. (KY-022)
// 필요한 라이브러리: "IRremote" (4.x)
// 배선 (KY-022):
//   S         → 42번 핀 (P1.10)
//   가운데(+) → 3V3
//   -         → GND
// 리모컨 버튼을 누르면 command 값이 나옵니다. 그 값으로 if 문을 만들어 보세요.
#include <Adafruit_TinyUSB.h>
#include <IRremote.hpp>

const int IR_PIN = 42;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  IrReceiver.begin(IR_PIN, ENABLE_LED_FEEDBACK);   // 수신 시작
  Serial.println("리모컨 버튼을 눌러 보세요");
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.print("프로토콜: ");
    Serial.print(getProtocolString(IrReceiver.decodedIRData.protocol));
    Serial.print("  command: 0x");
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();    // 다음 신호 받을 준비
  }
}

// serial_hello: USB 시리얼 모니터에 "안녕하세요"와 숫자를 1초마다 출력합니다.
// 시리얼 모니터 속도: 115200
//
// [중요] nucode:nrf52 1.0.2 코어에서는 Serial(USB)을 쓰려면
//   #include <Adafruit_TinyUSB.h>
// 를 반드시 맨 위에 넣어야 합니다. 빠뜨리면 컴파일(링크) 오류가 납니다:
//   undefined reference to `Serial' / `Adafruit_USBD_CDC::begin(unsigned long)'
#include <Adafruit_TinyUSB.h>

int count = 0;

void setup() {
  Serial.begin(115200);
  // USB 시리얼 연결을 최대 3초 기다림 (모니터를 안 열어도 프로그램은 계속 진행)
  while (!Serial && millis() < 3000) delay(10);
  Serial.println("안녕하세요! NU40DK 입니다.");
}

void loop() {
  Serial.print("count = ");
  Serial.println(count);
  count++;
  delay(1000);
}

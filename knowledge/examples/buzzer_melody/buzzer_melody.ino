// buzzer_melody: 수동 부저(KY-006)로 "학교종" 멜로디를 연주합니다.
// 배선 (KY-006 수동 부저):
//   S  → 42번 핀 (P1.10)
//   -  → GND
//   (가운데 핀은 연결 안 함)
// 능동 부저(KY-012)는 tone() 대신 digitalWrite(HIGH/LOW)로 켜고 끕니다.
#include <Adafruit_TinyUSB.h>

const int BUZZER_PIN = 42;

// 음 높이 (Hz)
#define NOTE_C5 523
#define NOTE_D5 587
#define NOTE_E5 659
#define NOTE_G5 784
#define NOTE_A5 880

// 학교종이 땡땡땡: 솔솔라라 솔솔미 솔솔미미레
int melody[] = { NOTE_G5, NOTE_G5, NOTE_A5, NOTE_A5, NOTE_G5, NOTE_G5, NOTE_E5,
                 NOTE_G5, NOTE_G5, NOTE_E5, NOTE_E5, NOTE_D5 };
int beats[]  = { 1, 1, 1, 1, 1, 1, 2,
                 1, 1, 1, 1, 3 };
const int NOTE_COUNT = sizeof(melody) / sizeof(melody[0]);

void setup() {
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  for (int i = 0; i < NOTE_COUNT; i++) {
    int ms = beats[i] * 300;
    tone(BUZZER_PIN, melody[i], ms);   // 소리 내기
    delay(ms + 50);                    // 음 사이 쉬기
  }
  noTone(BUZZER_PIN);
  delay(2000);
}

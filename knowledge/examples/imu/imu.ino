// imu: NU-IMU(6축, LSM6DS3TR-C 칩)로 가속도와 회전 속도를 읽습니다.
// 필요한 라이브러리: "Adafruit LSM6DS" (+ Adafruit BusIO, Adafruit Unified Sensor)
//
// 배선 (Qwiic 케이블 + 점퍼선 1개):
//   Qwiic 케이블: 모듈 Qwiic ↔ 보드 Qwiic  (3.3V, GND, SDA=26번, SCL=27번이 한 번에 연결)
//   점퍼선:       모듈 SDO → 보드 3V3       ← I2C 주소를 0x6B로 바꾸는 선 (꼭 필요!)
//   케이블이 없으면 헤더로: VCC → 3V3, GND → GND, SDA → 26, SCL → 27, SDO → 3V3
//
// [왜 SDO 선이 필요한가요?]
//   NU40DK 보드에는 충전 IC(BQ25186)가 I2C 주소 0x6A에 항상 붙어 있습니다.
//   NU-IMU의 기본 주소도 0x6A라서 그대로는 충전 IC와 겹칩니다.
//   SDO를 3V3에 연결하면(또는 모듈 뒷면 SB1을 납땜하면) NU-IMU 주소가 0x6B가 됩니다.
//   코드의 주소만 0x6B로 바꿔서는 모듈 주소가 바뀌지 않습니다.
//   (i2c_scanner 예제로 0x6A와 0x6B가 둘 다 보이는지 먼저 확인하세요)
// MPU6050 모듈이면 mpu6050 예제를 쓰세요.
#include <Adafruit_TinyUSB.h>
#include <Wire.h>
#include <Adafruit_LSM6DS3TRC.h>

Adafruit_LSM6DS3TRC imu;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  // NU-IMU는 0x6B로만 엽니다. 0x6A는 보드 충전 IC 주소라 열지 않습니다
  // (0x6A로 열면 충전 IC의 레지스터를 건드려 충전 설정이 바뀔 수 있음).
  if (imu.begin_I2C(0x6B)) {
    Serial.println("NU-IMU 시작 (주소 0x6B)");
  } else {
    Serial.println("NU-IMU를 0x6B에서 찾지 못했습니다.");
    Serial.println("1) SDO 핀이 3V3에 연결됐는지(또는 뒷면 SB1 납땜) 확인하세요. 안 하면 주소가 0x6A(충전 IC와 같음)입니다.");
    Serial.println("2) Qwiic 케이블(또는 SDA→26, SCL→27, VCC→3V3, GND→GND)을 확인하세요.");
    while (true) delay(100);
  }
}

void loop() {
  sensors_event_t accel, gyro, temp;
  imu.getEvent(&accel, &gyro, &temp);

  // 가속도 (m/s^2): 가만히 두면 한 축이 약 9.8 (중력)
  Serial.print("가속도 X:");
  Serial.print(accel.acceleration.x, 2);
  Serial.print(" Y:");
  Serial.print(accel.acceleration.y, 2);
  Serial.print(" Z:");
  Serial.print(accel.acceleration.z, 2);

  // 회전 속도 (rad/s)
  Serial.print("  | 자이로 X:");
  Serial.print(gyro.gyro.x, 2);
  Serial.print(" Y:");
  Serial.print(gyro.gyro.y, 2);
  Serial.print(" Z:");
  Serial.println(gyro.gyro.z, 2);
  delay(200);
}

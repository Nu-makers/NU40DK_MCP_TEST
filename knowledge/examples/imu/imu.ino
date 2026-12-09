// imu: NU-IMU(6축, LSM6DS3TR-C 칩)로 가속도와 회전 속도를 읽습니다.
// 필요한 라이브러리: "Adafruit LSM6DS" (+ Adafruit BusIO, Adafruit Unified Sensor)
// 배선: Qwiic 케이블로 보드의 Qwiic 커넥터에 연결 (또는 핀 헤더)
//   VCC → 3V3,  GND → GND,  SDA → 26번(P0.26),  SCL → 27번(P0.27)
//
// [주의] NU40DK 보드에는 충전 IC(BQ25186)가 I2C 주소 0x6A 에 항상 붙어 있습니다.
//        NU-IMU 의 기본 주소도 0x6A 라서 겹칩니다! NU-IMU 를 0x6B 로 설정해서 쓰세요.
//        (i2c_scanner 로 0x6B 가 보이는지 먼저 확인)
// MPU6050 모듈이면 mpu6050 예제를 쓰세요.
#include <Adafruit_TinyUSB.h>
#include <Wire.h>
#include <Adafruit_LSM6DS3TRC.h>

Adafruit_LSM6DS3TRC imu;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  // 0x6B 를 먼저 시도하고, 안 되면 0x6A (칩 ID 를 확인하므로 충전 IC 와 헷갈리지 않음)
  if (imu.begin_I2C(0x6B)) {
    Serial.println("NU-IMU 시작 (주소 0x6B)");
  } else if (imu.begin_I2C(0x6A)) {
    Serial.println("NU-IMU 가 0x6A 에서 응답합니다. 충전 IC 와 주소가 겹쳐 값이 틀릴 수 있으니 0x6B 로 바꾸세요.");
  } else {
    Serial.println("NU-IMU 를 찾지 못했습니다. 배선과 주소(0x6B)를 확인하세요.");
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

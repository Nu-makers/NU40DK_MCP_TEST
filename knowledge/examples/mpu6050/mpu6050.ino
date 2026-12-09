// mpu6050: MPU6050(GY-521) 6축 센서로 가속도와 회전 속도를 읽습니다.
// 필요한 라이브러리: "Adafruit MPU6050" (+ Adafruit BusIO, Adafruit Unified Sensor)
// 배선 (GY-521):
//   VCC → 3V3,  GND → GND,  SDA → 26번(P0.26),  SCL → 27번(P0.27)
//   (AD0 를 연결하지 않으면 주소 0x68, 3V3 에 연결하면 0x69)
#include <Adafruit_TinyUSB.h>
#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

Adafruit_MPU6050 mpu;

void setup() {
  Serial.begin(115200);
  while (!Serial && millis() < 3000) delay(10);
  if (!mpu.begin(0x68)) {
    Serial.println("MPU6050 을 찾지 못했습니다. i2c_scanner 로 확인하세요.");
    while (true) delay(100);
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
  Serial.println("MPU6050 시작");
}

void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  Serial.print("가속도 X:");
  Serial.print(a.acceleration.x, 2);
  Serial.print(" Y:");
  Serial.print(a.acceleration.y, 2);
  Serial.print(" Z:");
  Serial.print(a.acceleration.z, 2);
  Serial.print("  | 자이로 X:");
  Serial.print(g.gyro.x, 2);
  Serial.print(" Y:");
  Serial.print(g.gyro.y, 2);
  Serial.print(" Z:");
  Serial.println(g.gyro.z, 2);
  delay(200);
}

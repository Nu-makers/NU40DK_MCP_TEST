# UARTE: 하드웨어 UART (Serial1, Serial2)

출처: nRF52840 PS – UARTE (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/uarte.html), Pin assignments (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/pin.html), Nordic MDK `nrf52840_bitfields.h`(BAUDRATE 값과 실제 속도), NUCODE 코어 1.0.2 `Uart.cpp`·`HardwareSerial.h`·`variant.h`. 확인일 2026-12-04.

## 칩 사양

| 항목 | 값 |
| --- | --- |
| 인스턴스 | UARTE0, UARTE1 |
| 최대 속도 | 1 Mbps |
| 흐름 제어 | RTS/CTS 하드웨어 흐름 제어 지원 (둘 다 액티브 로우) |
| 패리티 | 없음 또는 **짝수(even)만**. 홀수 패리티 없음 |
| 정지 비트 | 1 또는 2 |
| 비트 순서 | LSB 먼저 |
| 데이터 전송 | EasyDMA. 한 번에 최대 65,535 바이트 (MAXCNT 16비트). 버퍼는 Data RAM에 있어야 한다 |
| 핀 설정 | TXD·RTS는 출력(평소 1), RXD·CTS는 입력. 아무 GPIO나 지정 가능 |
| 클럭 | 안정적인 통신에는 외부 크리스털(HFXO)을 켜야 한다고 PS가 적고 있다 |

### 지원 속도 (BAUDRATE 표준 값과 실제 속도)

| 설정 | 실제 속도 | 설정 | 실제 속도 |
| --- | --- | --- | --- |
| 1200 | 1205 | 38400 | 38369 |
| 2400 | 2396 | 56000 | 55944 |
| 4800 | 4808 | 57600 | 57554 |
| 9600 | 9598 | 76800 | 76923 |
| 14400 | 14401 | 115200 | 115108 |
| 19200 | 19208 | 230400 | 231884 |
| 28800 | 28777 | 250000 | 250000 |
| 31250 | 31250 | 460800 | 457143 |
| | | 921600 | 941176 |
| | | 1M | 1,000,000 |

- 실제 속도는 MDK 헤더 주석 값이다. 921600은 2% 넘게 빨라서 상대 장치에 따라 오류가 날 수 있다.

## NU40DK·Arduino에서

| 객체 | 하드웨어 | RX | TX |
| --- | --- | --- | --- |
| `Serial1` | UARTE0 | 33 (P1.01) | 34 (P1.02) |
| `Serial2` | UARTE1 | 8 (P0.08) | 6 (P0.06) |
| `Serial` | USB (UARTE 아님) | - | - |

- `Serial1.begin(속도)`: 적은 값 **이상**인 표준 속도 중 가장 가까운 값으로 맞춰진다 (Uart.cpp). 예: 100000 → 115200.
- 형식: `SERIAL_8N1`(기본), `SERIAL_8E1`, `SERIAL_8N2` 등. 홀수 패리티(`SERIAL_8O1`)는 칩이 지원하지 않는다.
- variant.h는 Serial2를 "J-Link CDC 연결"이라고 적었지만 이것은 다른 보드(PCA10056)의 주석이다. NU40DK에서는 일반 헤더 핀이다.
- Serial1의 P1.01·P1.02는 PS에서 "standard drive, low frequency I/O only"로 권장된 핀이다. 9600~115200은 일반적으로 쓰이지만, 매우 빠른 속도는 피한다 (기준 숫자는 이번에 확인하지 못함).
- UARTE0을 Serial1이, UARTE1을 Serial2가 쓰므로 하드웨어 UART는 이 두 개가 전부다. 더 필요하면 `SoftwareSerial`(코어 동봉)을 쓴다.

## 연결 규칙

- TX ↔ RX 엇갈려 연결, GND 공통.
- 3.3V 로직. 5V 장치 TX는 분압·레벨 시프터를 거친다 (`connect/another-board.md`).
- 사용 예제: `connect/serial.md`(Serial1 ↔ USB 다리), `connect/another-board.md`(Uno와 통신).

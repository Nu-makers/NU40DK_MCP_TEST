# USBD: USB 장치 기능

출처: nRF52840 PS – USBD (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/usbd.html), Recommended operating conditions (https://docs.nordicsemi.com/bundle/ps_nrf52840/page/recommended_op_conditions.html), NUCODE 코어 1.0.2 `boards.txt`(VID/PID, 1200 bps touch), `platform.txt`, `libraries/Adafruit_TinyUSB_Arduino`(예제 폴더), `cores/nRF5/main.cpp`. 2026-12-04 컴파일 시험. 확인일 2026-12-04.

## 칩 사양

| 항목 | 값 |
| --- | --- |
| 규격 | USB 2.0 **Full Speed (12 Mbps) device**. High Speed 없음 |
| 호스트 | 없음 (USB 키보드·메모리를 NU40DK에 꽂아 읽을 수 없다) |
| 엔드포인트 | 제어 EP0 (IN/OUT), 벌크/인터럽트 IN 7개 + OUT 7개 (각 64 바이트), 등시성(isochronous) IN 1 + OUT 1 (1 kB 공유) |
| 데이터 전송 | EasyDMA, 한 번에 하나 |
| 전원 | VBUS 핀에 5 V. USB PHY는 VBUS로 따로 전원을 받는다 (권장 4.35~5.5 V) |
| D+ 풀업 | 칩 안에 있고 소프트웨어로 켠다. 외부 풀업을 달면 안 된다 |
| 클럭 | 외부 크리스털(HFXO)이 켜져 있어야 USB가 동작한다 |
| 전기 | **D+·D− 핀은 5 V tolerant가 아니다** |

## NU40DK·Arduino에서

| 항목 | 값 |
| --- | --- |
| USB 이름 | 제조사 "NUCODE", 제품 "NU40DK nRF52840" (boards.txt) |
| VID / PID | `0x239A` / `0x80AC`(스케치 실행 중), `0x00DA` 또는 `0x00AC`(부트로더 — 버전에 따라 다름, 실보드는 0x00DA) |
| USB 스택 | Adafruit TinyUSB (코어에 포함된 `Adafruit_TinyUSB_Arduino` 라이브러리) |
| 업로드 | 1200 bps로 포트를 열었다 닫으면(1200-bps touch) 부트로더로 재시작 → adafruit-nrfutil로 DFU 전송 |

### 꼭 알아야 할 동작: `#include <Adafruit_TinyUSB.h>`

- USB 기능(가상 COM 포트 `Serial` 포함)은 Adafruit_TinyUSB 라이브러리에 있다.
- 스케치에 이 include가 없으면 라이브러리가 빌드에 들어가지 않는다. 2026-12-04 시험 결과:
  - Serial을 쓰는 스케치: `undefined reference to 'Serial'` 링크 오류
  - Serial을 안 쓰는 스케치(Blink 등): 컴파일은 되지만 USB 초기화 함수가 빠져 **실행 중에 USB 포트가 생기지 않는다** → 1200-bps touch 자동 리셋이 안 되므로 다음 업로드 때 RESET 버튼을 두 번 눌러 부트로더로 들어가야 한다.
  - `#include <bluefruit.h>`를 쓰면 Bluefruit 라이브러리가 TinyUSB를 함께 불러온다.
- 결론: **모든 스케치 맨 위에 `#include <Adafruit_TinyUSB.h>`를 꼭 넣는다** (실보드에서 확인한 동작). 업로드 후 COM 포트 번호가 바뀔 수 있다.

### 만들 수 있는 USB 장치

Adafruit_TinyUSB 라이브러리 예제 폴더: `CDC`, `HID`, `MIDI`, `MassStorage`, `Composite`, `Vendor`, `WebUSB`, `Video`, `DualRole`, `Host`.

| 종류 | 예 |
| --- | --- |
| CDC (가상 COM 포트) | `Serial` 시리얼 모니터 |
| HID | USB 키보드·마우스·게임패드 흉내 (매크로 키패드, 프레젠테이션 리모컨) |
| MIDI | USB MIDI 컨트롤러 (작곡 프로그램과 연결) |
| MassStorage | PC에서 USB 메모리처럼 보이기 (내부 플래시 사용, 고급) |
| WebUSB | 웹 페이지와 직접 통신 (Chrome) |

- `DualRole`·`Host` 예제는 추가 USB 호스트 칩(MAX3421E 등)이 필요한 다른 보드용이다. nRF52840 자체에는 USB 호스트 기능이 없다.
- HID·MIDI 예제는 Arduino IDE → File → Examples → Adafruit TinyUSB Library에서 연다. 이 보드에서의 동작은 아직 시험하지 않았다.

## 주의사항

- USB 케이블은 데이터 전송용을 쓴다.
- USB를 HID 키보드로 만들면 PC에 글자가 마구 입력될 수 있다. 버튼을 눌렀을 때만 보내도록 짠다.
- USB 포트로 외부 회로에 5 V를 공급하는 것은 보드 전원 설계를 따른다 (`board/power.md`).

/**
 * NU40 MCP 공용 데이터 형식.
 * knowledge/ 폴더의 JSON 파일은 모두 이 형식을 따른다.
 * (지식 파일을 고칠 때 서버 코드를 고칠 필요가 없도록, 필드는 여기서 고정한다.)
 */

/** 핀 사용 상태: 학생에게 추천 가능한지 판단하는 기준 */
export type PinStatus =
  | "free" // 자유롭게 사용 가능
  | "caution" // 사용 가능하지만 주의 필요 (예: 온보드 버튼과 공유, NFC 설정 필요)
  | "onboard" // 온보드 장치(LED/버튼 등)가 연결되어 있음 - 그 장치를 쓰는 용도로만 권장
  | "reserved"; // 사용 금지 (32kHz 크리스털, RESET, 디버그 등)

/** 핀 기능 태그. find_pins/check_wiring/시각화가 공통으로 사용 */
export type PinFunction =
  | "GPIO"
  | "ADC" // 아날로그 입력 가능 (AINx)
  | "PWM" // nRF52840은 모든 GPIO에서 PWM 가능
  | "I2C_SDA"
  | "I2C_SCL"
  | "SPI_MOSI"
  | "SPI_MISO"
  | "SPI_SCK"
  | "SPI_SS"
  | "UART_TX"
  | "UART_RX"
  | "NFC"
  | "QSPI"
  | "SWD"
  | "RESET"
  | "LED"
  | "BUTTON"
  | "VBAT_SENSE"
  | "QWIIC"
  | "POWER"
  | "GND";

export interface BoardPin {
  /** Arduino 핀 번호 (digitalWrite 등에 쓰는 숫자). 전원/GND 핀은 null */
  arduino_pin: number | null;
  /** 대표 이름. GPIO는 "P0.13" 형식, 전원은 "3V3", "GND" 등 */
  name: string;
  /** nRF52840 포트 이름 (P0.xx / P1.xx). 전원 핀은 null */
  mcu_pin: string | null;
  /** 코드/문서에서 쓰는 다른 이름들: "A0", "LED_BUILTIN", "PIN_LED1", "SDA", "D13" 등 */
  aliases: string[];
  /** 헤더 위치 ID: "L1".."L31"(왼쪽, 위→아래), "R1".."R31"(오른쪽), "SWD1".., "QWIIC1".. / 헤더에 없으면 null */
  header: string | null;
  functions: PinFunction[];
  /** 아날로그 이름 (A0~A7). 없으면 null */
  analog: string | null;
  /** 온보드 연결 장치 설명 (예: "LED1 (초록)", "Button1"). 없으면 null */
  onboard_use: string | null;
  status: PinStatus;
  /** 사용 제한/주의 (학생 눈높이 한국어 한 문장) */
  restrictions: string | null;
  /** 최대 입력 전압 (V). GPIO는 3.3 */
  voltage_max: number | null;
  /** 근거 (회로도 페이지, variant.h 등) */
  source?: string;
  notes?: string;
}

export interface HeaderLayout {
  /** 헤더 ID (예: "left", "right", "swd", "qwiic") */
  id: string;
  label: string;
  /** USB 커넥터를 위로 했을 때 위→아래 순서의 핀 이름 (BoardPin.name과 일치) */
  pins: string[];
}

export interface PinmapFile {
  board: string; // "NU40DK"
  version: string; // 지식 베이스 버전 (예: "2026.12.04")
  fqbn: string; // "nucode:nrf52:nu40dk"
  logic_voltage: number; // 3.3
  headers: HeaderLayout[];
  pins: BoardPin[];
  buses: {
    i2c: { sda: number; scl: number; wire: string; qwiic: boolean; notes?: string; /** 보드에 늘 붙어 있는 I2C 장치 (예: 충전 IC 0x6A) */ devices?: { address: string; name: string }[] }[];
    spi: { mosi: number; miso: number; sck: number; ss: number; notes?: string }[];
    uart: { rx: number; tx: number; serial: string; notes?: string }[];
  };
  /** 출처 및 불일치 메모 */
  sources: string[];
  discrepancies?: string[];
}

/** 센서/모듈 인터페이스 종류 */
export type SensorInterface =
  | "digital-in" // 모듈이 HIGH/LOW를 출력 → 보드가 읽음 (버튼, 장애물, PIR...)
  | "digital-out" // 보드가 HIGH/LOW를 출력 → 모듈 동작 (LED, 릴레이, 부저(능동))
  | "pwm" // 보드가 PWM 출력 (서보, 수동 부저, LED 밝기, RGB)
  | "analog" // 모듈이 전압 출력 → ADC로 읽음
  | "i2c"
  | "spi"
  | "uart"
  | "onewire" // DS18B20
  | "single-wire" // DHT11/22 전용 프로토콜
  | "ir" // 적외선 수신/송신
  | "pulse" // HC-SR04 등 펄스 폭 측정
  | "quadrature"; // 로터리 엔코더

export interface SensorModulePin {
  /** 모듈에 인쇄된 핀 이름 (예: "S", "VCC", "SDA", "OUT") */
  name: string;
  role: "vcc" | "gnd" | "signal" | "sda" | "scl" | "mosi" | "miso" | "sck" | "cs" | "tx" | "rx" | "analog" | "digital" | "trig" | "echo" | "other";
  description?: string;
}

export interface SensorWiring {
  module_pin: string;
  /** 보드 쪽 연결: GPIO는 Arduino 핀 번호, 전원은 "3V3" | "GND" | "VBUS" 같은 이름 */
  board: number | "3V3" | "GND" | "VBUS" | "VIN";
  note?: string;
}

export interface SensorEntry {
  id: string; // 파일명과 동일 (예: "dht11")
  name: string; // 한국어 표시 이름
  name_en?: string;
  aliases: string[]; // 검색용 (한/영, 모델명, 키트 번호)
  category: "environment" | "light" | "sound" | "motion" | "distance" | "input" | "output" | "display" | "actuator" | "communication" | "power" | "other";
  kits?: string[]; // 예: ["keyes-37"]
  interface: SensorInterface[];
  supply: {
    min_v: number;
    max_v: number;
    /** NU40DK에서 권장 전원 핀 */
    recommended: "3V3" | "VBUS" | "VIN";
  };
  /** 3.3V에서 동작이 확인/기대되는지 */
  works_at_3v3: "yes" | "no" | "maybe";
  /** 출력 신호가 5V가 될 수 있어 레벨 시프터/분압이 필요한지 */
  needs_level_shift: boolean;
  /** 모듈에 Qwiic(STEMMA QT) 커넥터가 있음 → sensor_guide가 Qwiic 케이블 연결을 먼저 안내 */
  qwiic?: boolean;
  /** Qwiic 케이블의 전원(빨간 선)이 들어가는 모듈 핀 이름 (예: NU-IMU는 VCC가 아니라 '3.3V') */
  qwiic_power_pin?: string;
  /** I2C 주소를 정하는 핀 (예: NU-IMU SDO: HIGH=0x6B, LOW·연결 안 함=0x6A) */
  i2c_address_select?: {
    pin: string;
    high: string;
    low: string;
    /** 그 핀을 연결하지 않았을 때 주소 */
    default: string;
    /** 납땜 점퍼 등 다른 방법 (예: 'SB1 솔더 브리지 연결 = 0x6B') */
    alt?: string;
  };
  module_pins: SensorModulePin[];
  /** NU40DK 기본 추천 배선 */
  default_wiring: SensorWiring[];
  i2c_addresses?: string[];
  library?: {
    name: string; // arduino-cli lib install 이름
    include: string; // 예: "DHT.h"
    version?: string;
    /** NU40DK(NUCODE nRF52 코어)에서 컴파일 확인 여부 */
    verified_compile: boolean;
    alternatives?: string[];
  } | null;
  /** 연결된 예제 이름 (knowledge/examples/<name>) */
  example?: string | null;
  /** 짧은 코드 스니펫 (예제가 없을 때) */
  snippet?: string;
  /** 원본 매뉴얼(Uno 기준) 핀 → NU40DK 변환 메모 */
  uno_conversion?: string;
  cautions: string[];
  beginner_tip: string;
  /** 응용 아이디어 */
  ideas?: string[];
  /** 검증 상태 (근거·날짜·버전) */
  verified: {
    compile: boolean;
    hardware: boolean;
    note?: string;
    /** 무엇으로 컴파일했나 (예: '예제 imu', 'snippet') */
    compile_method?: string;
    compile_date?: string; // YYYY-MM-DD
    hardware_date?: string | null;
    /** 실배선 확인에 쓴 보드 리비전 (예: 'NU40-DK-Basic-V2') */
    hardware_board?: string | null;
    core?: string; // 예: 'nucode:nrf52 1.0.2'
    fqbn?: string;
  };
  /** 지원 보드 버전 (헤더 배치 기준) */
  boards?: string[];
  /** 알려진 제약·충돌 (보드 장치·다른 센서와의 주소 충돌 등) */
  conflicts?: string[];
  /** 출처: 문자열 또는 {제목, 주소, 절} */
  source?: (string | { title: string; url?: string; section?: string })[];
}

/** 시각화용 배선 계획: render_wiring 도구의 입력 */
export interface WiringPlan {
  title: string;
  modules: {
    id: string; // 고유 ID (예: "dht11")
    label: string; // 표시 이름
    pins: string[]; // 모듈 핀 이름 순서 (그림에 위→아래로 그림)
    color?: string;
    /** 센서 카탈로그 id (sensor_guide가 채움) → 핀 역할·I2C 주소를 카탈로그에서 가져옴 */
    sensor?: string;
    /** 모듈 핀 → 역할 (vcc, gnd, sda, scl, signal, analog, other, nc …). 이름 추측보다 우선 */
    roles?: Record<string, string>;
    /** 실제로 설정한 I2C 주소 (예: SB1 납땜으로 '0x6B') */
    i2c_address?: string;
  }[];
  connections: {
    module: string; // modules[].id
    module_pin: string;
    /** 보드 핀: Arduino 번호(숫자) 또는 이름("3V3","GND","P0.26","A0","SDA") */
    board_pin: number | string;
    /** 선 색 (생략 시 역할에 따라 자동: 전원=빨강, GND=검정, 신호=노랑/초록/파랑...) */
    color?: string;
    note?: string;
  }[];
  notes?: string[];
}

export interface ToolTextResult {
  [key: string]: unknown;
  content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];
  isError?: boolean;
}

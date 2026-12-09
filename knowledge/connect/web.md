# 웹 페이지로 NU40DK 연결하기 (Web Bluetooth, Web Serial)

출처: Chrome Web Bluetooth 안내 (https://developer.chrome.com/docs/capabilities/bluetooth), Chrome Web Serial 안내 (https://developer.chrome.com/docs/capabilities/serial), MDN Web Bluetooth API (https://developer.mozilla.org/docs/Web/API/Web_Bluetooth_API), MDN Web Serial API (https://developer.mozilla.org/docs/Web/API/Web_Serial_API), Nordic UART Service UUID (Bluefruit52Lib BLEUart.cpp). 브라우저 지원 범위는 바뀔 수 있으니 위 문서에서 확인한다. 아래 HTML은 문법만 검토했고 실제 보드 연결 시험은 아직이다.

## 무엇을 할 수 있나

| 방식 | 연결 | 보드 쪽 코드 | 브라우저 |
| --- | --- | --- | --- |
| Web Bluetooth | 무선 BLE | `ble.md`의 BLE UART 예제 (`NU40DK-UART`) | PC Chrome·Edge, 안드로이드 Chrome. **아이폰 Safari 불가** |
| Web Serial | USB 케이블 | `serial.md`의 USB Serial 예제 | PC Chrome·Edge (데스크톱) |

공통 규칙:

- 연결은 반드시 **버튼 클릭** 같은 사용자 동작에서 시작해야 한다 (자동 연결 불가).
- 페이지는 HTTPS 또는 `http://localhost`에서 열어야 한다. 파일을 더블클릭(file://)해도 대부분 되지만, 안 되면 아래처럼 로컬 서버를 띄운다.

  ```bash
  python -m http.server 8000
  # 브라우저에서 http://localhost:8000/nu40-web.html
  ```

- Web Serial을 쓰는 동안 Arduino IDE 시리얼 모니터는 닫는다 (포트는 한 프로그램만).
- Web Bluetooth로 연결 중이면 스마트폰 앱은 같은 보드에 연결할 수 없다 (기본 1개 연결).

## 예제: nu40-web.html (복사해서 저장)

BLE 또는 USB로 연결하고, 보드가 보내는 `온도,A1` 줄을 화면에 표시하고, LED3를 켜고 끄는 명령(`1`/`0`)을 보낸다.

```html
<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>NU40DK 웹 연결</title>
  <style>
    body { font-family: sans-serif; margin: 16px; }
    button { font-size: 16px; margin: 4px; padding: 8px 12px; }
    #value { font-size: 40px; margin: 12px 0; }
    #log { height: 200px; overflow: auto; background: #f4f4f4; padding: 8px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <h1>NU40DK 웹 연결</h1>
  <button id="bleBtn">BLE로 연결</button>
  <button id="serialBtn">USB 시리얼로 연결</button>
  <button id="onBtn">LED 켜기</button>
  <button id="offBtn">LED 끄기</button>
  <div id="value">--</div>
  <div id="log"></div>

<script>
// Nordic UART Service (보드의 BLEUart와 같은 UUID, 소문자로 적는다)
const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_RX      = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // 웹 -> 보드 (write)
const NUS_TX      = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // 보드 -> 웹 (notify)

let send = null;      // 지금 연결된 방식의 "보내기" 함수
let lineBuf = '';     // 줄바꿈(\n)이 올 때까지 글자를 모아 둔다

function log(msg) {
  const el = document.getElementById('log');
  el.textContent += msg + '\n';
  el.scrollTop = el.scrollHeight;
}

// 받은 글자 조각을 줄 단위로 잘라 처리한다
function onText(chunk) {
  lineBuf += chunk;
  let i;
  while ((i = lineBuf.indexOf('\n')) >= 0) {
    const line = lineBuf.slice(0, i).trim();
    lineBuf = lineBuf.slice(i + 1);
    if (!line) continue;
    log(line);
    const parts = line.split(',');              // 예: "24.50,512"
    if (parts.length >= 2) {
      document.getElementById('value').textContent = parts[0] + ' °C / A1 ' + parts[1];
    }
  }
}

// ---------- Web Bluetooth ----------
async function connectBle() {
  if (!navigator.bluetooth) { log('이 브라우저는 Web Bluetooth를 지원하지 않습니다 (PC/안드로이드 Chrome 사용)'); return; }
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ services: [NUS_SERVICE] }, { namePrefix: 'NU40DK' }],
    optionalServices: [NUS_SERVICE]
  });
  device.addEventListener('gattserverdisconnected', () => { log('BLE 연결 끊김'); send = null; });
  const server  = await device.gatt.connect();
  const service = await server.getPrimaryService(NUS_SERVICE);
  const rx = await service.getCharacteristic(NUS_RX);
  const tx = await service.getCharacteristic(NUS_TX);
  const decoder = new TextDecoder();
  tx.addEventListener('characteristicvaluechanged', (e) => onText(decoder.decode(e.target.value)));
  await tx.startNotifications();
  const encoder = new TextEncoder();
  send = (text) => rx.writeValue(encoder.encode(text));
  log('BLE 연결됨: ' + (device.name || '이름 없음'));
}

// ---------- Web Serial ----------
async function connectSerial() {
  if (!navigator.serial) { log('이 브라우저는 Web Serial을 지원하지 않습니다 (PC Chrome/Edge 사용)'); return; }
  const port = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x239A }] });
  await port.open({ baudRate: 115200 });
  const encoder = new TextEncoderStream();
  encoder.readable.pipeTo(port.writable);
  const writer = encoder.writable.getWriter();
  send = (text) => writer.write(text);
  log('USB 시리얼 연결됨');

  const decoder = new TextDecoderStream();
  port.readable.pipeTo(decoder.writable);
  const reader = decoder.readable.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      onText(value);
    }
  } catch (err) {
    log('시리얼 읽기 끝: ' + err.message);   // 보드를 뽑거나 리셋하면 여기로 온다
  } finally {
    reader.releaseLock();
    send = null;
  }
}

async function sendCmd(text) {
  if (!send) { log('먼저 연결하세요'); return; }
  await send(text);
  log('보냄: ' + text);
}

document.getElementById('bleBtn').onclick    = () => connectBle().catch(e => log('BLE 오류: ' + e.message));
document.getElementById('serialBtn').onclick = () => connectSerial().catch(e => log('시리얼 오류: ' + e.message));
document.getElementById('onBtn').onclick     = () => sendCmd('1');
document.getElementById('offBtn').onclick    = () => sendCmd('0');
</script>
</body>
</html>
```

## 보드 쪽 코드 맞추기

- BLE: `ble.md`의 "방법 1: BLE UART" 예제를 그대로 올린다. 보드는 `24.50,512\n`처럼 줄을 보내고, `1`/`0`을 받으면 LED3를 켜고 끈다.
- USB: 같은 형식으로 보내려면 USB Serial 예제에서 `Serial.print(온도); Serial.print(','); Serial.println(값);`처럼 보낸다. `1`/`0`을 받으면 LED를 켜고 끄게 한다 (`serial.md`).
- 줄 끝은 `\n`으로 통일한다. 웹 코드가 `\n`까지 모아서 한 줄로 처리한다.

## 사용자 GATT 서비스(숫자)를 웹에서 읽기

`ble.md`의 사용자 서비스(Temperature int16 ×100)를 읽을 때는 글자 대신 숫자로 푼다.

```js
const SVC  = '9a2e0001-5b6c-4f1d-8e3a-7c4b2d1e0f90';
const TEMP = '9a2e0002-5b6c-4f1d-8e3a-7c4b2d1e0f90';
const LED  = '9a2e0003-5b6c-4f1d-8e3a-7c4b2d1e0f90';
// requestDevice의 filters/optionalServices에 SVC를 넣고 연결한 뒤:
const temp = await service.getCharacteristic(TEMP);
temp.addEventListener('characteristicvaluechanged', (e) => {
  const c = e.target.value.getInt16(0, true) / 100;   // true = 리틀엔디언
  log('온도 ' + c.toFixed(2) + ' °C');
});
await temp.startNotifications();
const led = await service.getCharacteristic(LED);
await led.writeValue(Uint8Array.of(1));               // LED3 켜기 (0이면 끄기)
```

## 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| `navigator.bluetooth`가 없다 | 아이폰 Safari·파이어폭스는 미지원. PC/안드로이드 Chrome 사용. 리눅스는 실험 기능 설정이 필요할 수 있다 |
| 장치 선택 창에 보드가 없다 | 보드가 광고 중인지, 다른 폰이 이미 연결했는지, PC 블루투스가 켜졌는지 |
| `SecurityError` | HTTPS나 localhost에서 열었는지, 버튼 클릭으로 시작했는지 |
| `NetworkError: Failed to execute 'open'` (Serial) | 다른 프로그램(시리얼 모니터)이 포트를 쓰고 있다 |
| 숫자가 이상하다 | 보드와 웹의 데이터 형식(글자/숫자, 엔디언, 배율)이 같은지 |
| 글자가 잘려서 온다 | BLE 알림은 한 번에 짧게 온다. 위 코드처럼 `\n`까지 모아서 처리한다 |

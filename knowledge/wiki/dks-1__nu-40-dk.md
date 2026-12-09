---
title: "NU-40 DK 보드 페이지 V1 (DKs 이전 메뉴)"
source: https://nucode.gitbook.io/nuseries/dks-1/nu-40-dk
fetched: 2026-12-04
---
# NU-40 DK 보드 페이지 V1 (DKs 이전 메뉴)

> NUCODE WIKI 스냅샷 (원문 영어). 원본: https://nucode.gitbook.io/nuseries/dks-1/nu-40-dk · 수집일: 2026-12-04

***

## Downloads

- **NU-40 DK Downloads SHORTCUT** → [NU-40 DK](https://nucode.gitbook.io/nuseries/downloads-1/nu-40-dk)

## Pin Layout

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FRETABfISFC3iw3ajbZDh%2Fimage.png?alt=media&token=7728fa74-48c3-4885-b7ca-cdab353decd3)

## Arduino IDE Setup

### Download Arduino IDE

Go to <https://www.arduino.cc/en/software/> and install the latest Arduino IDE.

### Add NU Board Manager URL

1\) Open Arduino IDE **preferences** menu.

* Windows / Linux: File → Preferences
* macOS: Arduino IDE → Preferneces

2\) Find **Additional Boards Manager URLs** and add the NU board package URL:\
<https://raw.githubusercontent.com/Nucode01/Adafruit_nRF52_Arduino/refs/heads/master/package_nuduino_index.json>

> **Warning**
> The Board Manager URL must point to a package index file. Do not enter a normal GitHub repository URL.

3\) Click **OK** to save the setting.

### Install NU Board Package

1\) Open **Tools → Board → Boards Manager**.

2\) Search **NUBoard nRF52 by NUCODE** and install it.

### Select NU-40 DK

Select Tools **→ Board → NUBoards nRF52 → NU40DK nRF52840**.

### Start with Examples

After selecting the NU-40 DK board and the correct port, upload a basic example sketch to check that the Arduino IDE setup is working correctly.

## VSCode Setup

#### SDK / IDE Setting

Install the following SDK/tools required for your board and development environment.

| SDK/Tool | Download Link |
| --- | --- |
| nRF Connect SDK | [nRF Connect SDK Download](https://developer.nordicsemi.com/nRF_Connect_SDK/) |
| nRF5 SDK | [nRF5 SDK Download](https://www.nordicsemi.com/Products/Development-software/nRF5-SDK) |
| nRF Command Line Tools | [nRF Command Line Tools Download](https://www.nordicsemi.com/Products/Development-tools/nrf-command-line-tools) |
| nRF Connect for Desktop | [nRF Connect for Desktop Download](https://www.nordicsemi.com/Products/Development-tools/nRF-Connect-for-desktop) |
| Segger Embedded Studio | [Segger Embedded Studio Download](https://www.nordicsemi.com/Products/Development-tools/Segger-Embedded-Studio) |
| nRF Sniffer for Bluetooth LE | [nRF Sniffer Download](https://www.nordicsemi.com/Products/Development-tools/nRF-Sniffer-for-Bluetooth-LE) |
| nRF Util | [nRF Util GitHub Repository](https://github.com/NordicSemiconductor/pc-nrfutil) |

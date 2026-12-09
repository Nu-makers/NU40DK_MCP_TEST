---
title: "NU-40 DK 보드 페이지: 외형·핀 레이아웃·Arduino/VSCode 설치·문제 해결 (DKs)"
source: https://nucode.gitbook.io/nuseries/dks/nu-40-dk
fetched: 2026-12-04
---
# NU-40 DK 보드 페이지: 외형·핀 레이아웃·Arduino/VSCode 설치·문제 해결 (DKs)

> NUCODE WIKI 스냅샷 (원문 영어). 원본: https://nucode.gitbook.io/nuseries/dks/nu-40-dk · 수집일: 2026-12-04

***

## Quick Start with NU-40 DK

- 영상: <https://youtu.be/tTXgOb90NAw?si=rD_OYMkNow2hlGWW>

> **Note**
> Go [Arduino IDE Setup](#arduino-ide-setup) to view the overview

- 영상: <https://www.youtube.com/watch?v=LHT2HoND52o>

> **Note**
> Go [VSCode Setup](#vscode-setup) to view the overview

- **Go to NU-40 DK** **StartGuide [KR]** → <https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FMUpIqtnFsdfOy1rX0eaD%2F2026NUCODE_NU40DK_Getting_Started_Guide_KR.pdf?alt=media&token=a6e7d439-7968-4a09-933d-1ff55e99e2e1>
- **Go to NU-40 DK** **StartGuide [EN]** → <https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FiKGO0GDzyflz6M5HCw3c%2F2026NUCODE_NU40DK_Getting_Started_Guide_EN.pdf?alt=media&token=4e3f2553-91bc-468c-b348-0cf87a560a4a>

> **Danger**
> Having trouble?
>
> If you encounter any issues while setting up or using your NU-40 DK, check the [Troubleshooting](#troubleshooting) section below for step-by-step solutions.

## Downloads

- **Go to NU-40 DK Downloads** → [NU-40 DK](https://nucode.gitbook.io/nuseries/downloads/nu-40-dk)

## Realistic View

* **NU-40 DK V2**

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FhGh22XSol2nnO9TApukS%2Fimage.png?alt=media&token=b774e51b-4796-44f9-95f2-0d814586390e)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2Fy3Nl2WkFMt92N8JWa7wF%2Fimage.png?alt=media&token=6d1196fb-836a-4978-93c6-bacf7484e26c)

## Pin Layout

> **Note**
> NU-40 DK V1 and NU-40 DK V2 use the same pin layout.\
> Hardware connections, pin assignments, and expansion connector compatibility are identical between the two versions.

* **NU-40 DK V2**

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FLzja1xDrF4eEcJxpICNY%2Fimage.png?alt=media&token=8d9c85f8-7989-4635-9bdb-42ca72f949de)

* **NU-40 DK V1**

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2Fn6CPiWtFELgSmRIaaIvJ%2Fimage.png?alt=media&token=511b1e49-1ccd-44c7-b17c-685110dac932)

## Arduino IDE Setup

### Install Arduino IDE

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

> **Note**
> You can check some **Demo codes** [here](https://nucode.gitbook.io/nuseries/downloads/nu-40-dk#demo-code).

## VSCode Setup

### Install SEGGER J-Link

Go to <https://www.segger.com/downloads/jlink/#J-LinkSoftwareAndDocumentationPack> and install the latest J-Link Software and Documentation Pack for your OS.

### Install nRF Utill

Go to <https://www.nordicsemi.com/Products/Development-tools/nRF-Util/Download?lang=en#infotabs> and install nRF Util for your OS.

### Install nRF Connect SDK

1\) Install **VS Code**

Go to <https://code.visualstudio.com/download> and install Visual Studio Code.

2\) Install **nRF Connect Extension Pack**

Open VS Code and install **nRF Connect Extension Pack** from the Extensions menu.

3\) Install **Toolchain** and **SDK**

**Open the nRF Connect menu** in VS Code - Click **Manage Toolchains** and **install** the required toolchain - Click **Manage SDKs** and **install** the required nRF Connect SDK version.

### Check SDK Path

After installation, check the installed SDK path.

**Open the nRF Connect menu** in VS Code - Click **Manage SDKs** - Click **Open SDK directory** - Check **the folder path of the installed SDK version name**, such as `v3.4.0`.

Example:

```
opt/nordic/ncs/v3.4.0
```

### Set Zephyr Environment

Move to the path checked in Step 4 using the terminal and run the environment script.

macOS / Linux:

```
source zephyr/zephyr-env.sh
```

Windows:

```
zephyr\zephyr-env.cmd
```

### Create NU Board Files

**Open the nRF Connect menu** in VS Code - Click **Create a new board** - Enter the board information:

| Item | Value |
| --- | --- |
| Board name | NU40DK |
| Description | NU40DK |
| Vendor name | NUCODE |
| SoC | nRF52840-QIAA |
| Board root | Select the desired path |

Click **Create Board**.

After creation, check that **the boards folder** and **board definition files** are generated.

### Start with Examples

After creating the NU40 DK board files, start with a basic Zephyr sample to check that the VS Code setup is working correctly.

## Troubleshooting

Having issues with your NU-40 DK? Find the problem that best matches what you're experiencing and follow the steps below.

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FqyZDXOQpyKmHKqfda8ak%2Fimage.png?alt=media&token=7e0e9b70-ee56-43c8-a97a-b73d3fa5cbee)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FCzi40zzvVSvJF3icdkqj%2Fimage.png?alt=media&token=806dbf50-d822-43ac-8116-8bbbc5f20112)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2Fkk0r3K45OhbUgOaSFPn1%2Fimage.png?alt=media&token=d05768fa-fd49-4b8b-a0a4-ad3a9d2ad76c)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FwRfx6kmnmI2zwhYNjP0R%2Fimage.png?alt=media&token=427a26c4-187e-4390-8b74-3a528615264c)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FArfin3kDviiuMau6tanG%2Fimage.png?alt=media&token=a34bd94e-e8c8-417f-83eb-c400cd232a52)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FqNd88nLH3bNMvUuKR3b9%2Fimage.png?alt=media&token=e8084afd-e55c-45b5-b6fd-c739643d206b)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FaNf29utyyQC54t0g1tN6%2Fimage.png?alt=media&token=3d8ffb65-f6c3-4a65-ade2-d2ae970a6127)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FNCMF942jloDnvBszuwme%2Fimage.png?alt=media&token=78ffdc5e-603b-43ba-b4bf-317955b74317)

![image](https://1938972866-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2F1HdCYZuvMPJuIeKs5ySY%2Fuploads%2FOWaA1aF6r4JxeiHi768U%2Fimage.png?alt=media&token=ec57ed42-2333-4b17-97cc-41519bb3a7ea)

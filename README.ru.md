<a href="https://param0.github.io/aera-cerro-build/?lang=ru"><img src="assets/banner.jpg" width="100%" alt="AERA Recovery для nubia Z60 Ultra"></a>

# AERA Recovery для nubia Z60 Ultra

Неофициальная сборка современного кастомного Recovery AERA R1.0 Beta для nubia Z60 Ultra (NX721J / cerro): расшифровка Android, Wi-Fi 7, встроенный браузер, ADB Sideload, резервные копии и автоустановщик в браузере.

**[Скачать релиз](../../releases/latest)** &nbsp;·&nbsp; **[Прошить прямо из браузера](https://param0.github.io/aera-cerro-build/flash/)** &nbsp;·&nbsp; **[Попробовать установщик в браузере](https://param0.github.io/aera-cerro-build/?lang=ru#install)** &nbsp;·&nbsp; [Страница проекта](https://param0.github.io/aera-cerro-build/?lang=ru) &nbsp;·&nbsp; [In English](README.md)

## Что работает

<a href="https://param0.github.io/aera-cerro-build/?lang=ru#works"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/status-ru-dark.svg"><img src="assets/status-ru-light.svg" width="100%" alt="AERA Recovery для nubia Z60 Ultra"></picture></a>

Яркая плитка работает, с рамкой — частично, серая — пока нет. На [странице проекта](https://param0.github.io/aera-cerro-build/?lang=ru#works) плитки можно нажимать, а ниже те же подробности списком:

<details>
<summary><b>Подробный список возможностей</b></summary>
<br>

- **Расшифровка**. Расшифровывает пользовательский раздел Android (FBE) прямо в Recovery.
- **ADB Sideload**. Прошивка OTA-архивов, доступ к памяти по MTP и полноценный ADB shell.
- **Wi-Fi в Recovery**. Поднятый драйвер Wi-Fi (rfkill + vendor cfg) и загрузка плагинов прямо с телефона.
- **Браузер WPE**. Встроенный браузер WebKit работает с настроенными cgroup2 и /dev/kgsl-3d0.
- **Экран и сенсор**. Чёткий интерфейс под экран Z60 Ultra с правильным форматом пикселей.
- **База мультибута**. Рекомендуемое Recovery для автоустановщиков Windows 11, Arch Linux ARM и UEFI.
- **Терминал**. Полноценная консоль с BusyBox и доступом к разделам UFS.
- **10 фиксов**. Все 10 аппаратных правок задокументированы и применяются воспроизводимо в одном скрипте.

</details>

## Установка через браузер (Windows / Linux / macOS)

Есть два способа, оба с проверкой контрольной суммы:

- **[Из браузера](https://param0.github.io/aera-cerro-build/flash/)**: Chrome, Edge или Opera, программы ставить не нужно. Телефон переводится в Fastboot, образ пишется в оба слота.
- **Автоустановщик на компьютере** ниже: сам скачивает релиз, `adb` и `fastboot`. Принимает и ваши файлы.

Автоустановщик в браузере сам скачает образ AERA, проверит MD5, переведёт телефон в Fastboot, прошьёт recovery_a и recovery_b и сразу загрузит вас в AERA.

1. Скачайте [архив репозитория](https://github.com/param0/aera-cerro-build/archive/refs/heads/master.zip) и распакуйте его целиком.
2. Запустите `install.cmd` в Windows (Python и `adb`/`fastboot` скачаются сами, если их нет), `./install.sh` в Linux или `install.command` в macOS.
3. Откроется мастер в браузере: он найдёт телефон, сам скачает последний релиз, проверит контрольные суммы и проведёт установку по шагам.

1. **Подключите телефон.** Загрузчик должен быть разблокирован. Подойдёт Android с USB-отладкой, Recovery или Fastboot.
2. **Запустите автоустановщик.** Распакуйте архив и откройте <code>install.cmd</code> (Windows), <code>./install.sh</code> (Linux) или <code>install.command</code> (macOS).
3. **Прошейте или попробуйте.** Выберите постоянную установку (<code>recovery_a</code> + <code>recovery_b</code>) или временный запуск <code>fastboot boot</code>.

<details>
<summary><b>Запуск из командной строки (без браузера)</b></summary>
<br>

```sh
./install.sh --console
```

Все параметры покажет `./install.sh --help`.

</details>

<details>
<summary><b>Сборка из исходников (10 фиксов)</b></summary>
<br>

```bash
bash build-aera-cerro.sh              # полная синхронизация (~90 ГБ) + сборка
NO_SYNC=1   bash build-aera-cerro.sh  # только пересборка
```

Внутри `build-aera-cerro.sh` применены и описаны 10 проверенных на живом устройстве правок (bp2a, формат пикселей, USB/ADB, Wi-Fi WCN7850, BusyBox, cgroup2 + kgsl для браузера, сжатие UPX под 100 МБ раздел recovery).

</details>

## Частые вопросы

<details>
<summary><b>Стираются ли данные при прошивке AERA Recovery?</b></summary>
<br>

Нет. Затрагиваются только разделы recovery_a и recovery_b — система и файлы остаются на месте.

</details>

<details>
<summary><b>Зачем нужен именно AERA Recovery?</b></summary>
<br>

AERA — современное Recovery с расшифровкой Android, Wi-Fi и полным ADB в режиме Recovery, поэтому оно идеально подходит для установки Windows 11, Arch Linux ARM и кастомных прошивок.

</details>

<details>
<summary><b>Как собрать AERA из исходников?</b></summary>
<br>

Запустите <code>bash build-aera-cerro.sh</code> (нужно ~90 ГБ, скрипт собирает образ и прошиваемый .zip с 10 документированными фиксами).

</details>

---

Другие проекты для nubia Z60 Ultra (`cerro`): [Windows 11](https://github.com/param0/Nubia-Z60-Ultra-Windows) · [Arch Linux ARM](https://github.com/param0/Nubia-Z60-Ultra-ArchLinuxARM) · [UEFI Boot Menu](https://github.com/param0/Nubia-Z60-Ultra-UEFI) · [Infinity X 17](https://github.com/param0/infinity-x-cerro) · [uwuAOSP 17](https://github.com/param0/uwuaosp-cerro)

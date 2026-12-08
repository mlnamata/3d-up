# Techta Laser TL 50 – měřicí přístroj pro Techta Plan

Koncept vlastního hardwaru k aplikaci **Techta Plan**: laserový dálkoměr a sklonoměr v jednom těle, navržený pro zaměřování truhlářů, tesařů a stavařů. Firmware i deska jsou ve fázi návrhu. Aplikační strana je hotová a otestovaná:

- protokol: `src/devices/techtaProtocol.ts`, testy v `techtaProtocol.test.ts`;
- připojení: `src/devices/laser.ts`;
- panel přístroje: `src/components/panels/SidePanels.tsx`.

## Proč vlastní přístroj

| Problém s běžnými dálkoměry | Řešení TL 50 |
|---|---|
| Safari na iPadu neumí Web Bluetooth, takže Bosch ani Leica nejdou připojit napřímo. | Přístroj je zároveň **BLE klávesnice (HID)**: hodnota se „napíše“ do aplikace v jakémkoli prohlížeči. |
| Komunikační protokoly výrobců jsou uzavřené a mění se s firmwarem. | Vlastní otevřený protokol **TLP v1** pod kontrolou Techty, verzovaný a s CRC. |
| Tesař potřebuje sklon krokví a schodnic, dálkoměr ho pošle jen výjimečně. | **Sklonoměr** (MEMS) posílá náklon s každým paketem. Aplikace nastaví sklon vybrané čáry jedním klepnutím. |
| Řemeslník neví, jestli přístroj vydrží celý den. | Aplikace ukazuje **stav baterie** a varování při slabé baterii. |
| Měření z rohu niky je nepřesné. | **Koncový kolík** a volba reference (přední hrana / zadní hrana / kolík) přenášená v paketu. |

## Cílové parametry (návrh)

| Parametr | Cíl |
|---|---|
| Rozsah měření vzdálenosti | 0,05–50 m |
| Přesnost vzdálenosti | ±1,5 mm (typicky, do 10 m), závisí na zvoleném laserovém modulu |
| Rozlišení v protokolu | 0,1 mm |
| Sklon (pitch/roll) | ±180°, cílová přesnost ±0,2° po kalibraci |
| Laser | třída 2 (< 1 mW), viditelný červený 635 nm, EN 60825-1 |
| Komunikace | Bluetooth LE 5: GATT (TLP v1) + HID klávesnice zároveň |
| Napájení | Li-ion 1S ~1000 mAh, nabíjení USB-C; cíl > 3 000 měření nebo 1 týden práce |
| Displej | paměťový LCD čitelný na přímém slunci (stejná filozofie jako světlý režim aplikace) |
| Odolnost | IP54, pád z 1,5 m, pryžový rámeček |
| Mechanika | závit 1/4" na stativ, magnety na zadní straně (ocelové profily), koncový kolík, poutko |

## Blokové schéma

```
             ┌────────────────────────── Techta Laser TL 50 ─────────────────────────┐
  USB-C ─────┤ nabíjení Li-ion 1S ── baterie ── palivoměr (I²C)                      │
             │                                     │                                 │
             │   laserový modul (UART) ◄──────► MCU BLE 5 (GATT + HID) ◄──► IMU (I²C/SPI)
             │                                   │      │                            │
             │   tlačítka: MĚŘ · REŽIM · REF ───►│      └──► paměťový LCD (SPI)      │
             │   bzučák, LED stavu ◄─────────────┘                                   │
             └───────────────────────────────────────────────────────────────────────┘
                                      ▲ Bluetooth LE
                     iPad / Android: Techta Plan (PWA)
```

## Návrh součástek

Kandidáti pro prototyp. Dostupnost, cenu a certifikace ověří nákup a vývoj.

| Blok | Kandidát | Poznámka |
|---|---|---|
| MCU + rádio | Nordic **nRF52840** (certifikovaný modul) | BLE 5, souběžně GATT a HID, USB pro servis a aktualizace firmware; SDK Zephyr / nRF Connect |
| Laserový modul | OEM laserový dálkoměrný modul s UART (výrobci OEM modulů pro ruční dálkoměry) | Výběr podle přesnosti, rozsahu a ceny. Kalibrace offsetu se provádí na lince. |
| IMU / sklonoměr | ST **LSM6DSO** nebo Bosch **BMI270** | Statický náklon z akcelerometru. Šestipolohová kalibrace na kus. |
| Palivoměr | Analog Devices **MAX17048** | Procenta baterie pro paket TLP. |
| Nabíjení | nabíjecí obvod Li-ion 1S s power-path (např. TI **BQ24074**) | USB-C 5 V |
| Displej | paměťový LCD (např. Sharp Memory LCD ~1,3") | Čitelný na slunci, odběr v µA. |
| Ochrana | TVS na USB, ESD na tlačítkách, reverzní ochrana baterie | Pro prostředí stavby. |

## Protokol TLP v1 (Techta Laser Protocol)

Jediný zdroj pravdy je `src/devices/techtaProtocol.ts`. Firmware musí kódovat bajt po bajtu stejně, protože testy aplikace ověřují přesně tento formát.

**GATT služba** `a7c40001-5f3b-4d2e-9a61-7e3d2c1b0a90`:

| Charakteristika | UUID | Vlastnosti | Obsah |
|---|---|---|---|
| Measurement | `a7c40002-…-7e3d2c1b0a90` | notify | paket 16 B (níže) |
| Control | `a7c40003-…-7e3d2c1b0a90` | write | příkaz (opcode + parametr) |

Dále se používají standardní služby Battery (0x180F) a Device Information (0x180A): model, sériové číslo a verze firmware.

**Paket Measurement** (little-endian, 16 B, vejde se do výchozího MTU):

| Bajty | Typ | Význam |
|---|---|---|
| 0 | u8 | verze protokolu = 1 |
| 1 | u8 | obsah: bit0 vzdálenost, bit1 náklon |
| 2–3 | u16 | pořadové číslo měření; aplikace podle něj zahodí duplicitní notifikace |
| 4–7 | u32 | vzdálenost v 0,1 mm |
| 8–9 | i16 | pitch v 0,01°: sklon měřené přímky od vodorovné |
| 10–11 | i16 | roll v 0,01° |
| 12 | u8 | příznaky: bit0 od zadní hrany, bit1 slabá baterie, bit2 chyba / mimo rozsah, bit3 průběžné měření |
| 13 | u8 | baterie v % |
| 14–15 | u16 | CRC-16/CCITT-FALSE přes bajty 0–13 (poly 0x1021, init 0xFFFF; „123456789“ → 0x29B1) |

**Příkazy Control:**

| Opcode | Parametr | Akce |
|---|---|---|
| 0x01 | – | změřit |
| 0x02 / 0x03 | – | laser zapnout / vypnout |
| 0x04 | u8 0/1/2 | reference: přední hrana / zadní hrana / koncový kolík |
| 0x05 | u8 0/1 | průběžné měření vyp/zap |
| 0x06 | – | pípnout (najdi přístroj) |

**Režim klávesnice (HID):** dlouhý stisk tlačítka REŽIM. Přístroj po měření pošle text `2412.3⏎` (mm, desetinná tečka). Numerická klávesnice aplikace ho zachytí. Funguje v Safari na iPadu bez další aplikace. Náklon a baterie se v tomto režimu nepřenášejí.

## Firmware (návrh architektury)

- **RTOS:** Zephyr / nRF Connect SDK. Vlákna: měření, IMU, BLE, UI.
- **Stavy:** spánek → probuzení tlačítkem → laser zapnut → měření → notifikace → po 90 s nečinnosti spánek.
- **Měření:** medián ze 3 čtení laserového modulu. K výsledku se přičte offset zvolené reference z kalibrace.
- **Náklon:** průměr akcelerometru za 200 ms v klidu (detekce pohybu z gyroskopu). Odesílá se s každým měřením a při změně o víc než 0,1°.
- **Kalibrace na kus:**
  - offset vzdálenosti pro všechny 3 reference;
  - šestipolohová kalibrace IMU.
  Data se uloží do flash. Sériové číslo je i na štítku s QR kódem.
- **Aktualizace:** OTA přes BLE (MCUboot) a servisně přes USB.
- **Spotřeba:** spánek < 20 µA. Měření je krátký puls (laser + MCU). Hlavní odběr je laser a podsvícení – paměťový LCD žádné podsvícení nepotřebuje.

## Návaznost na platformu Techta

- **Stejná servisní filozofie jako u strojů:** standardní díly, servis v Česku, diagnostika. Verzi firmware a chyby měření může přístroj hlásit do přehledu.
- **Techta Track:** přístroj může volitelně vysílat BLE beacon jako Track Tag, takže je vidět ve flotile nářadí firmy.
- **Techta Plan:** zaměření (fáze 2) zapisuje kóty z přístroje a zamyká je. Sklon jde přímo do výpočtu krovu (fáze 3: délky a úhly řezů).

## Postup vývoje

1. **Prototyp na vývojových deskách:** nRF52840 DK + laserový modul + IMU breakout. Ověření protokolu proti aplikaci (simulace TL 50 v aplikaci už posílá skutečné pakety TLP).
2. **EVT:** první vlastní deska plošných spojů, 3D tištěný kryt, kalibrační přípravek.
3. **DVT:** vstřikovaný kryt, IP54, pádové zkoušky, spotřeba, test na stavbách s Techta Plan.
4. **PVT a certifikace:**
   - CE: RED 2014/53/EU (rádio), EMC, LVD;
   - laser EN 60825-1, třída 2, včetně štítků;
   - RoHS;
   - Bluetooth SIG listing.
5. **Výroba:** kalibrace na lince, QR sériové číslo, záznam kalibrace ke kusu.

## Co aplikace už umí

- Připojení přes Web Bluetooth (Chrome/Edge na Androidu a PC, Bluefy na iPadu) s profily TL 50, Bosch GLM a Leica DISTO.
- **Simulace TL 50:** posílá skutečně zakódované pakety TLP, takže aplikace prochází stejnou cestou jako se skutečným přístrojem.
- Panel přístroje zobrazuje:
  - baterii;
  - živý sklon;
  - akci „Nastavit sklon vybrané čáry“: čára se otočí kolem nižšího konce a délka zůstane;
  - poslední měření.
- Režim klávesnice: hodnoty se zapíšou do otevřené numerické klávesnice.

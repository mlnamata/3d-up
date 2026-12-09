# Techta TM 3 – laser, úhloměr a svinovací metr v jednom

Vlastní měřicí přístroj k aplikaci **Techta Plan** pro iPad. Jedno tělo, tři měřidla, která řemeslník na stavbě stejně nosí:

1. **Laserový dálkoměr** – místnosti, stropy, dlouhé stěny.
2. **Digitální úhloměr** se sklopným ramenem a sklonoměrem – úhly rohů, pokosy, sklon krokví.
3. **Svinovací metr 5 m** s elektronickým odečtem – niky, otvory, vnitřky skříní, všude, kam laser nedosáhne.

Každá hodnota jde stisknutím tlačítka přes Bluetooth rovnou do výkresu v aplikaci. Kóta se zamkne a ví se, čím byla změřená.

Stav: návrh hardwaru (tento dokument). Aplikační strana je hotová a otestovaná:

- protokol: `src/devices/techtaProtocol.ts`, testy v `techtaProtocol.test.ts`;
- připojení: `src/devices/laser.ts` (nativní Bluetooth v aplikaci pro iPad, Web Bluetooth v prohlížeči);
- úhly v rozích: `src/canvas/angle.ts`, testy v `angle.test.ts`;
- panel přístroje se třemi režimy: `src/components/panels/SidePanels.tsx`.

> Navazuje na dřívější koncept Techta Laser TL 50 (jen laser + sklonoměr). TM 3 ho nahrazuje. Protokol v2 přijímá i pakety v1 z prvních vzorků.

## Proč tři v jednom

| Situace na stavbě | Dnes | S TM 3 |
|---|---|---|
| Vnitřní šířka niky, otvor pro dvířka, sokl | Svinovací metr, hodnota se ručně opisuje do papíru nebo tabletu. Chyby v opisu. | Vytáhnu pásmo, stisknu **SEND**, hodnota je v kótě. Kóta je označená „ze svinovacího metru“. |
| Délka místnosti, výška stropu | Laser jiné značky. Na iPadu se nespojí (Safari nemá Web Bluetooth). | Laser ve stejném těle. Nativní aplikace se spojí přímo. |
| Roh není 90° (stará zástavba) | Úhloměr na papír, pak počítání pokosu pro lišty a pracovní desku. | Sklopím rameno do rohu, úhel se propíše do výkresu a aplikace rovnou ukáže **pokos** (92° roh → 44° na každém díle). |
| Sklon krokve, schodnice, střechy | Vodováha se stupnicí nebo mobil. | Sklonoměr v těle, „Nastavit sklon čáry“ jedním klepnutím. |
| Tři přístroje, tři nabíječky, tři ztracené věci | — | Jeden přístroj, USB-C, stav baterie v aplikaci. |

## Cílové parametry (návrh)

| Parametr | Cíl |
|---|---|
| **Laser** – rozsah | 0,05–50 m |
| Laser – přesnost | ±1,5 mm typicky do 10 m (podle zvoleného modulu) |
| Laser – bezpečnost | třída 2 (< 1 mW), 635 nm, EN 60825-1 |
| **Metr** – délka pásma | 5 m, šířka 19 mm, ocel s nylonovým povrchem, stupnice mm/cm |
| Metr – elektronický odečet | rozlišení 0,1 mm, přesnost ±1 mm na 5 m po kalibraci |
| Metr – vnitřní měření | tlačítko „+ tělo“: k pásmu se přičte délka těla (pro měření mezi stěnami) |
| **Úhloměr** – rozsah ramene | 0–270° (vnitřní i vnější roh) |
| Úhloměr – přesnost | ±0,1° po kalibraci, rozlišení 0,01° |
| **Sklonoměr** (pitch/roll) | ±180°, ±0,2° po kalibraci |
| Komunikace | Bluetooth LE 5: GATT (TLP v2) + HID klávesnice |
| Napájení | Li-ion 1S ~1200 mAh, USB-C; cíl 1 týden práce |
| Displej | paměťový LCD čitelný na slunci, ukazuje aktivní měřidlo |
| Odolnost | IP54, pád z 1,5 m, pryžové rohy |
| Mechanika | broušená spodní plocha a hrana jako reference, závit 1/4", magnet na zadní straně, poutko |
| Rozměry (odhad) | cca 150 × 70 × 40 mm, 320 g (určuje cívka pásma) |

## Mechanické uspořádání

```
        pohled z boku                                pohled zespodu
   ┌──────────────────────────────┐            ┌──────────────────────────────┐
   │ LCD    [MĚŘ] [SEND] [ÚHEL]   │            │  sklopné rameno (220 mm)     │
   │                              ├─► laser    │  ═══════════════════════╗    │
   │   ┌──────────┐               │            │                         ║ ◄── čep s magnetem
   │   │  cívka   │  kolečko      │            │      broušená základna  ║    │   + enkodér AS5048A
   │   │  pásma   │  enkodéru ──► ├─► pásmo    │                         ║    │
   │   └──────────┘  (na pásce)   │   s háčkem └─────────────────────────╨────┘
   └──────────────────────────────┘
     zadní hrana = reference pro laser i metr („+ tělo“)
```

- **Laser** míří dopředu, ve stejné ose jako ústí pásma. Obě měří od stejné přední / zadní hrany.
- **Pásmo** vychází dole vpředu. Délku neměří cívka (její průměr se mění s navinutím), ale **kolečko s enkodérem přitlačené přímo na pásku**. To je stejný princip jako u digitálních metrů na trhu, nezávislý na navinutí.
- **Nula pásma:** Hallův snímač u ústí pozná zasunutý háček a vynuluje čítač. Posuvný háček (vůle 1 mm) se kompenzuje stejně jako u běžného metru.
- **Úhloměr:** rameno je ve složené poloze zapuštěné do spodní plochy (nepřekáží). Po sklopení svírá se základnou úhel, který měří absolutní magnetický enkodér v čepu – po zapnutí není potřeba nulovat. Tlačítko ÚHEL (dlouze) nastaví relativní nulu, např. pro přenášení úhlu.
- **Sklonoměr** (IMU) měří náklon celého těla – položené na krokev, schodnici, střešní lať.

## Blokové schéma

```
             ┌──────────────────────────────── Techta TM 3 ─────────────────────────────────┐
  USB-C ─────┤ nabíjení Li-ion 1S ── baterie ── palivoměr (I²C)                             │
             │                                    │                                         │
             │  laserový modul (UART) ◄────► MCU BLE 5 (GATT + HID) ◄────► IMU (I²C/SPI)     │
             │  enkodér pásma (ABI/QEI) ─────►    │   │   │                                 │
             │  Hall „háček zasunut“ ────────►    │   │   └──► paměťový LCD (SPI)           │
             │  enkodér ramene (SPI) ────────►    │   └──────► bzučák, LED                  │
             │  tlačítka MĚŘ · SEND · ÚHEL · REŽIM ┘                                        │
             └──────────────────────────────────────────────────────────────────────────────┘
                                          ▲ Bluetooth LE
                        iPad: aplikace Techta Plan (nativní, CoreBluetooth)
```

## Návrh součástek

Kandidáti pro prototyp. Dostupnost, cenu a certifikace ověří nákup a vývoj.

| Blok | Kandidát | Poznámka |
|---|---|---|
| MCU + rádio | Nordic **nRF52840** (certifikovaný modul) | BLE 5, souběžně GATT a HID; má hardwarový dekodér kvadratury (QDEC) pro enkodér pásma |
| Laserový modul | OEM dálkoměrný modul s UART | Výběr podle přesnosti, rozsahu a ceny; kalibrace offsetu na lince |
| Enkodér pásma | ams OSRAM **AS5047P** (14 bit, výstup ABI) nebo **AS5600** + magnet na hřídelce kolečka | Kolečko Ø 10 mm pogumované, přítlak pružinou; ~0,002 mm/krok, skutečnou přesnost určí prokluz → kalibrace na kus |
| Snímač nuly pásma | Hallův spínač (např. **DRV5032**) + magnet v háčku | Nulování čítače při zasunutí |
| Enkodér ramene | ams OSRAM **AS5048A** (14 bit, SPI) + diametrálně magnetovaný magnet v čepu | Absolutní úhel, 0,022°/krok; po kalibraci ±0,1° |
| IMU / sklonoměr | ST **LSM6DSO** nebo Bosch **BMI270** | Šestipolohová kalibrace na kus |
| Palivoměr | Analog Devices **MAX17048** | Procenta baterie do paketu |
| Nabíjení | TI **BQ24074** (power-path) | USB-C 5 V |
| Displej | Sharp Memory LCD ~1,3" | Čitelný na slunci, odběr v µA |
| Pásmo | OEM pásmo 5 m × 19 mm s háčkem a brzdou | Kupuje se hotová cívka od výrobce metrů |
| Ochrana | TVS na USB, ESD na tlačítkách, reverzní ochrana baterie | Prostředí stavby |

## Protokol TLP v2 (Techta Laser Protocol)

Jediný zdroj pravdy je `src/devices/techtaProtocol.ts`. Firmware musí kódovat bajt po bajtu stejně – testy aplikace ověřují přesně tento formát.

**GATT služba** `a7c40001-5f3b-4d2e-9a61-7e3d2c1b0a90`:

| Charakteristika | UUID | Vlastnosti | Obsah |
|---|---|---|---|
| Measurement | `a7c40002-…-7e3d2c1b0a90` | notify | paket 18 B (níže) |
| Control | `a7c40003-…-7e3d2c1b0a90` | write | příkaz (opcode + parametr) |

Standardní služby Battery (0x180F) a Device Information (0x180A): model, sériové číslo, verze firmware.

**Paket Measurement v2** (little-endian, 18 B – vejde se do jedné notifikace při výchozím MTU 23):

| Bajty | Typ | Význam |
|---|---|---|
| 0 | u8 | verze protokolu = 2 |
| 1 | u8 | obsah: bit0 vzdálenost, bit1 náklon, bit2 úhel ramene; bity 4–5 zdroj vzdálenosti (0 laser, 1 metr) |
| 2–3 | u16 | pořadové číslo; aplikace podle něj zahodí duplicitní notifikace |
| 4–7 | u32 | vzdálenost v 0,1 mm |
| 8–9 | i16 | pitch v 0,01° – sklon od vodorovné |
| 10–11 | i16 | roll v 0,01° |
| 12–13 | u16 | úhel ramene úhloměru v 0,01°, 0–360° |
| 14 | u8 | příznaky: bit0 od zadní hrany, bit1 slabá baterie, bit2 chyba / mimo rozsah, bit3 průběžné měření |
| 15 | u8 | baterie v % |
| 16–17 | u16 | CRC-16/CCITT-FALSE přes bajty 0–15 (poly 0x1021, init 0xFFFF; „123456789“ → 0x29B1) |

Kdy přístroj posílá paket:

- stisk **MĚŘ** → vzdálenost z laseru (zdroj 0) + aktuální náklon a úhel;
- stisk **SEND** → délka pásma (zdroj 1) + náklon a úhel;
- bez stisku → telemetrie (náklon, úhel, baterie) při změně o víc než 0,1°, nejvýš 5× za sekundu, bez bitu vzdálenosti.

**Příkazy Control:**

| Opcode | Parametr | Akce |
|---|---|---|
| 0x01 | – | změřit laserem |
| 0x02 / 0x03 | – | laser zapnout / vypnout |
| 0x04 | u8 0/1/2 | reference: přední hrana / zadní hrana / koncový kolík |
| 0x05 | u8 0/1 | průběžné měření vyp/zap |
| 0x06 | – | pípnout (najdi přístroj) |
| 0x07 | – | vynulovat úhloměr v aktuální poloze ramene |
| 0x08 | – | odeslat délku pásma (jako SEND) |
| 0x09 | u8 1–60 | automatické vypnutí po N minutách |
| 0x0A | u8 0/1 | zvuk tlačítek a potvrzení |
| 0x0B | u8 0/1 | režim klávesnice (HID) trvale zapnutý |
| 0x0C | u8 0/1/2 | jednotky na displeji: mm / cm / m |
| 0x0D | UTF-8, max. 16 B | jméno přístroje v Bluetooth (např. „TM 3 – Pepa“) |

Nastavení 0x04 a 0x09–0x0D si přístroj ukládá do flash. Aplikace je navíc posílá při každém připojení, takže platí i po resetu nebo po půjčení přístroje jinému iPadu.

**Device Information Service (0x180A):** aplikace při připojení čte model (0x2A24), sériové číslo (0x2A25) a verzi firmware (0x2A26). Podle nich vede přístroj ve správě zařízení a hlídá aktualizace. Firmware se bude aktualizovat přes Bluetooth (MCUboot + SMP).

**Režim klávesnice (HID):** dlouhý stisk REŽIM. Přístroj po měření pošle text `2412.3⏎` (mm, desetinná tečka) z laseru i metru. Funguje v jakékoli aplikaci a prohlížeči. Úhel, náklon a baterie se v tomto režimu nepřenášejí.

## Jak aplikace hodnoty použije

- **Laser a metr:** délka se zapíše do vybrané čáry / obdélníku (nebo do otevřené numerické klávesnice) a kóta se zamkne. Inspektor ukazuje, odkud kóta je: „z dálkoměru“ / „ze svinovacího metru“.
- **Úhloměr:** vyber čáru, která v rohu navazuje na jinou (stěna na stěnu). „Nastavit úhel rohu“ natočí čáru kolem rohu na naměřený úhel; délka zůstane a navazující prvky se posunou podle vazeb. Vnější roh (rameno 268°) aplikace přepočte na úhel mezi stěnami (92°). Panel zároveň ukazuje **pokos** pro lišty a soklíky: (180° − úhel) / 2.
- **Sklonoměr:** „Nastavit sklon čáry“ natočí čáru kolem nižšího konce – krokev, schodnice.

## Firmware (návrh architektury)

- **RTOS:** Zephyr / nRF Connect SDK. Vlákna: laser, pásmo, úhloměr + IMU, BLE, UI.
- **Laser:** medián ze 3 čtení modulu + offset zvolené reference z kalibrace.
- **Pásmo:** QDEC čítá pulzy kolečka; délka = pulzy × kalibrační konstanta (mm/pulz) + offset háčku; nula od Hallova snímače. Režim „+ tělo“ přičte délku těla.
- **Úhloměr:** čtení AS5048A přes SPI, korekce nelinearity z kalibrační tabulky (24 bodů po 15°), plovoucí průměr za 100 ms.
- **Náklon:** průměr akcelerometru za 200 ms v klidu (detekce pohybu z gyroskopu).
- **Kalibrace na kus** (uloží se do flash, sériové číslo s QR na štítku):
  - offset laseru pro 3 reference;
  - mm/pulz pásma na kalibrační dráze 0 / 1 / 3 / 5 m;
  - tabulka úhloměru proti referenčnímu úhelníku 0–270°;
  - šestipolohová kalibrace IMU.
- **Spánek** po 90 s nečinnosti (< 20 µA); probuzení tlačítkem nebo vytažením pásma (Hall).
- **Aktualizace:** OTA přes BLE (MCUboot), servisně USB.

## Postup vývoje

1. **Prototyp na vývojových deskách:** nRF52840 DK + laserový modul + AS5047P na kolečku u běžného metru + AS5048A v 3D tištěném kloubu + IMU. Ověření protokolu proti aplikaci (simulace TM 3 v aplikaci už posílá skutečné pakety TLP v2 pro všechna tři měřidla).
2. **EVT:** vlastní deska plošných spojů, 3D tištěný kryt s cívkou a ramenem, kalibrační přípravky (dráha pro pásmo, referenční úhelník).
3. **DVT:** vstřikovaný kryt, IP54, pádové zkoušky, životnost pásma a kloubu ramene (cykly), test na stavbách s Techta Plan.
4. **PVT a certifikace:**
   - CE: RED 2014/53/EU (rádio), EMC, LVD;
   - laser EN 60825-1, třída 2, včetně štítků;
   - délková měřidla: ověřit, zda se cílí na třídu přesnosti pásma (EN/OIML), nebo se prodává jako pomocné měřidlo;
   - RoHS;
   - Bluetooth SIG listing.
5. **Výroba:** kalibrace na lince, QR sériové číslo, záznam kalibrace ke kusu.

## Návaznost na platformu Techta

- **Stejná servisní filozofie jako u strojů:** standardní díly, servis v Česku, diagnostika – verze firmware a chyby měření může přístroj hlásit do přehledu.
- **Techta Track:** přístroj může vysílat BLE beacon jako Track Tag, takže je vidět ve flotile nářadí.
- **Techta Plan:** zaměření (fáze 2) zapisuje kóty z laseru i metru a úhly rohů; sklon a úhly jdou do výpočtu krovu a kuchyňských desek (fáze 3).

## Bez přístroje: měření iPadem

Když TM 3 není po ruce, každé měřidlo má v aplikaci náhradu z čidel iPadu (méně přesnou):

| Měřidlo | iPad | Přesnost (orientačně) |
|---|---|---|
| Laser / metr | **Kamera (ARKit)** – zaměřovací kříž, „Bod“ na začátek a konec. Na iPadu Pro s LiDARem se měří z hloubkové mapy. Nativní plugin `ios/App/App/TechtaMeasurePlugin.swift`. | ±1 cm, s LiDARem kolem ±5 mm na pár metrů |
| Úhloměr | **Gyroskop:** iPad zády na 1. stěnu → zachytit, na 2. stěnu → zachytit; roh = 180° − otočení. | ±1° |
| Sklonoměr | **Akcelerometr:** iPad displejem nahoru na plochu; kalibrace na rovné ploše vyrovná fotoaparát a obal. | ±0,3° |

Výpočty: `src/devices/ipadSensors.ts` (testy `ipadSensors.test.ts`). Kóty z kamery mají zdroj „kamerou iPadu“, aby bylo vidět, co je potřeba přeměřit přístrojem před výrobou.

## Co aplikace už umí

- Nativní Bluetooth v aplikaci pro iPad (CoreBluetooth) a Web Bluetooth v prohlížeči; profily Techta TM 3, Bosch GLM, Leica DISTO.
- **Simulace TM 3:** posílá skutečně zakódované pakety TLP v2 pro laser, metr i úhloměr.
- Panel „Přístroj“ se třemi režimy – Laser · Metr · Úhloměr – každý s přístrojem i iPadem; stav baterie, živý úhel a sklon, pokos pro lišty, posledních 6 měření se zdrojem.
- Tlačítko „Kamerou“ přímo v numerické klávesnici kóty.
- Režim klávesnice: hodnoty se zapíšou do otevřené numerické klávesnice.
- **Správa zařízení:**
  - evidence přístrojů: baterie, firmware, sériové číslo, počet měření, kdy byl přístroj naposledy vidět;
  - nastavení přístroje z iPadu: reference, jednotky, vypnutí, zvuk, režim klávesnice;
  - přejmenování (zapíše se i do přístroje), „Najít pípnutím“, zapnutí paprsku a měření spuštěné z iPadu;
  - kontrola přesnosti: 3 měření známé délky nebo úhelník 90°, tolerance a uložení korekce, upozornění po půl roce;
  - aktualizace firmware s průběhem;
  - komu je přístroj svěřený, poznámka a záruka podle data nákupu;
  - historie měření se zakázkou a export do CSV, údaje pro servis, upozornění na slabou baterii.
- **Měřicí nástroje** (měření se v nich nezapisují do výkresu):
  - plocha a objem;
  - nepřímá výška (Pythagoras) a výška ze sklonu;
  - vytyčení roztečí s pípnutím na bodě;
  - min/max při průběžném měření;
  - součet a rozdíl úseků.

# encore

[ภาษาไทย](#ภาษาไทย) · [Español](#español) · [English](#english)

## ภาษาไทย

ปลั๊กอินสำหรับ AnyaWave จำว่าแต่ละเซิร์ฟเวอร์ Discord เล่นเพลงอะไร สรุปเป็นรายงาน และเรียกเพลงกลับมาเล่นได้ ใช้โปรโตคอล `aw-plugin/1` เขียนด้วย Node.js ไฟล์เดียว ไม่ต้องติดตั้งแพ็กเกจเพิ่ม (Node 20 ขึ้นไป)

### ติดตั้ง

1. คัดลอก `plugins.d/encore.json` ไปไว้ในโฟลเดอร์ `plugins.d` ของ AnyaWave แล้วเปลี่ยน `token` เป็นค่าของคุณเอง
2. เปิดปลั๊กอินก่อน โดยใช้ token เดียวกัน:

```sh
ENCORE_TOKEN='your-token' node encore.mjs
```

3. เปิด AnyaWave ในล็อกตอนเริ่มจะมีบรรทัด `Remote plugin: encore`

### เล่นเพลง

| identifier | ได้อะไร |
|---|---|
| `encore:top` | เพลงที่เล่นบ่อยสุด |
| `encore:recent` | เพลงที่เพิ่งเล่น |
| `encore:shuffle` | สุ่มจากเพลงที่เคยเล่น |
| `encore:top:<guildId>` | เฉพาะเซิร์ฟเวอร์เดียว (ใช้กับทุกแบบได้) |

ได้ไม่เกิน 100 เพลง AnyaWave แคชรายการไว้ 5 นาที รวมถึงแบบสุ่ม (ปรับด้วย `AW_PLUGIN_CACHE_SECONDS`)

### รายงาน

```sh
curl -H "Authorization: $AW_PASSWORD" 'http://localhost:2333/v4/plugins/encore/report?hours=24'
```

| คำสั่ง | ได้อะไร |
|---|---|
| `GET /v4/plugins/encore/report` | สรุปเป็นข้อความภาษาไทย |
| `GET /v4/plugins/encore/stats` | ตัวเลขแบบ JSON |
| `GET /v4/plugins/encore/tracks` | เพลงยอดนิยมแบบ JSON |
| `DELETE /v4/plugins/encore/guild?guild=<id>` | ลบข้อมูลของเซิร์ฟเวอร์นั้น |

สามคำสั่งแรกใส่ `?guild=<id>` ได้ ส่วน `hours` (1-720) ใช้กับ report และ stats

### ตั้งค่า

| ตัวแปร | ค่าเริ่มต้น |
|---|---|
| `ENCORE_TOKEN` | ต้องตั้งเอง |
| `ENCORE_HOST` | `127.0.0.1` |
| `ENCORE_PORT` | `9110` |
| `ENCORE_FILE` | `data/encore.json` |

### Docker Compose

เปลี่ยน `url` ใน `encore.json` เป็น `http://encore:9110` และอย่าเปิด `ports` ของ encore สู่อินเทอร์เน็ต

```yaml
services:
  encore:
    build: ./encore
    restart: unless-stopped
    environment:
      ENCORE_TOKEN: ${ENCORE_TOKEN}
    volumes:
      - encore-data:/app/data

  anyawave:
    # keep your existing settings and add these
    environment:
      AW_PLUGIN_DIR: /plugins.d
    volumes:
      - ./encore/plugins.d:/plugins.d:ro

volumes:
  encore-data:
```

### ข้อควรรู้

- เก็บเฉพาะ guild ID ข้อมูลเพลง และข้อความผิดพลาด ไม่เก็บ user ID
- เวลาเล่นนับจากนาฬิกา ช่วงหยุดชั่วคราวจึงถูกนับด้วย แต่ไม่เกินความยาวเพลง
- เพลงที่ไม่ใช่ลิงก์ไฟล์ตรงจะถูกหาเสียงใหม่จากชื่อเพลง จึงอาจได้คนละไฟล์
- เก็บสูงสุด 500 เพลงต่อเซิร์ฟเวอร์ และสถิติรายชั่วโมง 30 วัน
- บันทึกลงดิสก์ทุก 10 วินาที ถ้าไฟดับอาจเสียข้อมูลช่วงล่าสุด

ทดสอบ: `node --test`

## Español

Plugin para AnyaWave que recuerda qué reproduce cada servidor de Discord, genera informes y permite volver a escuchar las canciones. Usa el protocolo `aw-plugin/1`, es un solo archivo de Node.js y no necesita paquetes adicionales (Node 20 o superior).

### Instalación

1. Copia `plugins.d/encore.json` en la carpeta `plugins.d` de AnyaWave y cambia `token` por un valor propio.
2. Inicia primero el plugin con el mismo token:

```sh
ENCORE_TOKEN='your-token' node encore.mjs
```

3. Inicia AnyaWave. En el registro de arranque aparecerá `Remote plugin: encore`.

### Reproducción

| Identificador | Qué devuelve |
|---|---|
| `encore:top` | Las canciones más reproducidas |
| `encore:recent` | Las reproducidas recientemente |
| `encore:shuffle` | El historial en orden aleatorio |
| `encore:top:<guildId>` | Solo un servidor (sirve con los tres) |

Máximo 100 canciones. AnyaWave guarda la lista en caché 5 minutos, también la aleatoria (`AW_PLUGIN_CACHE_SECONDS`).

### Informes

```sh
curl -H "Authorization: $AW_PASSWORD" 'http://localhost:2333/v4/plugins/encore/report?hours=24'
```

| Petición | Qué devuelve |
|---|---|
| `GET /v4/plugins/encore/report` | Resumen en texto (en tailandés) |
| `GET /v4/plugins/encore/stats` | Cifras en JSON |
| `GET /v4/plugins/encore/tracks` | Canciones más reproducidas en JSON |
| `DELETE /v4/plugins/encore/guild?guild=<id>` | Borra los datos de ese servidor |

Las tres primeras admiten `?guild=<id>`. `hours` (1-720) se usa en report y stats.

### Configuración

| Variable | Valor por defecto |
|---|---|
| `ENCORE_TOKEN` | obligatorio |
| `ENCORE_HOST` | `127.0.0.1` |
| `ENCORE_PORT` | `9110` |
| `ENCORE_FILE` | `data/encore.json` |

### Docker Compose

Cambia `url` en `encore.json` a `http://encore:9110` y no publiques los puertos de encore en internet.

```yaml
services:
  encore:
    build: ./encore
    restart: unless-stopped
    environment:
      ENCORE_TOKEN: ${ENCORE_TOKEN}
    volumes:
      - encore-data:/app/data

  anyawave:
    # keep your existing settings and add these
    environment:
      AW_PLUGIN_DIR: /plugins.d
    volumes:
      - ./encore/plugins.d:/plugins.d:ro

volumes:
  encore-data:
```

### Notas

- Solo guarda IDs de servidor, datos de canciones y mensajes de error; no guarda IDs de usuario.
- El tiempo se mide por reloj, así que las pausas cuentan, sin superar la duración de la canción.
- Lo que no es un enlace directo se busca de nuevo por título, y puede sonar otra versión.
- Máximo 500 canciones por servidor y 30 días de estadísticas por hora.
- Guarda en disco cada 10 segundos; un corte de luz puede perder lo más reciente.

Pruebas: `node --test`

## English

An AnyaWave plugin that remembers what each Discord server plays, builds reports and lets you replay the tracks. It speaks the `aw-plugin/1` protocol, is a single Node.js file and needs no extra packages (Node 20 or later).

### Installation

1. Copy `plugins.d/encore.json` into AnyaWave's `plugins.d` folder and change `token` to your own value.
2. Start the plugin first, with the same token:

```sh
ENCORE_TOKEN='your-token' node encore.mjs
```

3. Start AnyaWave. The start-up log shows `Remote plugin: encore`.

### Playing

| Identifier | What you get |
|---|---|
| `encore:top` | Most played tracks |
| `encore:recent` | Recently played tracks |
| `encore:shuffle` | Play history in random order |
| `encore:top:<guildId>` | One server only (works with all three) |

Up to 100 tracks. AnyaWave caches the list for 5 minutes, including the shuffled one (`AW_PLUGIN_CACHE_SECONDS`).

### Reports

```sh
curl -H "Authorization: $AW_PASSWORD" 'http://localhost:2333/v4/plugins/encore/report?hours=24'
```

| Request | What you get |
|---|---|
| `GET /v4/plugins/encore/report` | Text summary (in Thai) |
| `GET /v4/plugins/encore/stats` | Numbers as JSON |
| `GET /v4/plugins/encore/tracks` | Top tracks as JSON |
| `DELETE /v4/plugins/encore/guild?guild=<id>` | Deletes that server's data |

The first three accept `?guild=<id>`. `hours` (1-720) applies to report and stats.

### Configuration

| Variable | Default |
|---|---|
| `ENCORE_TOKEN` | required |
| `ENCORE_HOST` | `127.0.0.1` |
| `ENCORE_PORT` | `9110` |
| `ENCORE_FILE` | `data/encore.json` |

### Docker Compose

Change `url` in `encore.json` to `http://encore:9110`, and do not expose encore's port to the internet.

```yaml
services:
  encore:
    build: ./encore
    restart: unless-stopped
    environment:
      ENCORE_TOKEN: ${ENCORE_TOKEN}
    volumes:
      - encore-data:/app/data

  anyawave:
    # keep your existing settings and add these
    environment:
      AW_PLUGIN_DIR: /plugins.d
    volumes:
      - ./encore/plugins.d:/plugins.d:ro

volumes:
  encore-data:
```

### Notes

- Stores only server IDs, track details and error messages; no user IDs.
- Listening time is wall-clock, so pauses count, capped at the track length.
- Tracks without a direct audio link are matched again by title, so the version may differ.
- At most 500 tracks per server and 30 days of hourly statistics.
- Saves to disk every 10 seconds; a power cut can lose the latest changes.

Tests: `node --test`

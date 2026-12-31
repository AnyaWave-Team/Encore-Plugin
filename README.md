# encore: ปลั๊กอินสำหรับ AnyaWave

จำว่าแต่ละเซิร์ฟเวอร์ Discord เล่นเพลงอะไรไปบ้าง สรุปเป็นรายงาน และเรียกเพลงฮิตกลับมาเล่นได้
ใช้โปรโตคอล `aw-plugin/1` เขียนด้วย Node.js ไฟล์เดียว ไม่ต้องติดตั้งแพ็กเกจเพิ่ม (ต้องใช้ Node 20 ขึ้นไป)

## ติดตั้ง

1. คัดลอก `plugins.d/encore.json` ไปไว้ในโฟลเดอร์ `plugins.d` ของ AnyaWave แล้วเปลี่ยน `token` เป็นค่าของคุณเอง
2. เปิดปลั๊กอินก่อน โดยใช้ token เดียวกัน:

   ```sh
   ENCORE_TOKEN='token-ของคุณ' node encore.mjs
   ```

3. เปิด AnyaWave ในล็อกตอนเริ่มจะมีบรรทัด `Remote plugin: encore`

## เล่นเพลง

ส่งเป็น identifier ให้ `/v4/loadtracks` หรือใช้กับคำสั่ง play ของบอท ถ้าบอทส่งข้อความต่อไปตรงๆ

| identifier | ได้อะไร |
|---|---|
| `encore:top` | เพลงที่เล่นบ่อยสุด |
| `encore:recent` | เพลงที่เพิ่งเล่น |
| `encore:shuffle` | สุ่มจากเพลงที่เคยเล่น |
| `encore:top:<guildId>` | เฉพาะเซิร์ฟเวอร์เดียว (ใช้กับทุกแบบได้) |

ได้ไม่เกิน 100 เพลง AnyaWave แคชรายการไว้ 5 นาที รวมถึงแบบสุ่ม (ปรับด้วย `AW_PLUGIN_CACHE_SECONDS`)

## ดูรายงาน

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

## ตั้งค่า

| ตัวแปร | ค่าเริ่มต้น |
|---|---|
| `ENCORE_TOKEN` | ต้องตั้งเอง |
| `ENCORE_HOST` | `127.0.0.1` |
| `ENCORE_PORT` | `9110` |
| `ENCORE_FILE` | `data/encore.json` |

## ใช้กับ Docker Compose

เพิ่มใน `docker-compose.yml` แล้วเปลี่ยน `url` ใน `encore.json` เป็น `http://encore:9110`
อย่าใส่ `ports` ให้ encore เพราะไม่ควรเปิดสู่อินเทอร์เน็ต

```yaml
  encore:
    build: ./encore
    restart: unless-stopped
    environment:
      ENCORE_TOKEN: ${ENCORE_TOKEN}
    volumes:
      - encore-data:/app/data

  anyawave:
    # ของเดิม และเพิ่มสองบรรทัดนี้
    environment:
      AW_PLUGIN_DIR: /plugins.d
    volumes:
      - ./encore/plugins.d:/plugins.d:ro

volumes:
  encore-data:
```

## ข้อควรรู้

- เก็บเฉพาะ guild ID และข้อมูลเพลง ไม่เก็บ user ID
- เวลาเล่นนับจากนาฬิกา ช่วงที่กดหยุดชั่วคราวจึงถูกนับด้วย แต่ไม่เกินความยาวเพลง
- เพลงที่ไม่ใช่ลิงก์ไฟล์ตรงจะถูกหาเสียงใหม่จากชื่อเพลง จึงอาจได้คนละไฟล์กับครั้งแรก
- เก็บสูงสุด 500 เพลงต่อเซิร์ฟเวอร์ และสถิติรายชั่วโมง 30 วัน
- บันทึกลงดิสก์ทุก 10 วินาที ถ้าไฟดับอาจหายไปไม่เกิน 10 วินาทีล่าสุด

ทดสอบ: `node --test`

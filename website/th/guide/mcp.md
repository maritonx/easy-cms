# MCP {#mcp}

::: info หน้านี้สอนอะไร
การให้ผู้ช่วย AI เช่น Claude, Cursor หรือ VS Code อ่านและเขียนเนื้อหาผ่าน Model Context Protocol
โดยใช้ API key ที่จำกัดว่าทำอะไรได้บ้าง

**ควรอ่านก่อน:** [API keys](./api-keys) และ [Plugins](./plugins)
:::

::: warning ทดลอง (experimental)
plugin นี้อยู่ในขั้นทดลอง ใช้เลขเวอร์ชันเดียวกับ Easy CMS ส่วนอื่น แต่ option, endpoint และข้อมูลยังอาจเปลี่ยนใน
minor release ได้ แม้หลัง 1.0 เพราะไม่อยู่ใต้[สัญญาความเสถียร](./versioning#experimental) changelog และ
[คู่มืออัปเกรด](./upgrading) จะบอกว่าเปลี่ยนอะไร
:::

`@easy-cms/plugin-mcp` ทำให้ CMS ของคุณเป็น MCP server ผู้ช่วยที่เชื่อมต่อจะค้นหาบทความ ร่างบทความใหม่
แก้คำผิดหลายหน้า หรืออัปโหลดรูปได้ แต่ทำได้เฉพาะ collection และการกระทำที่ API key อนุญาต ทุกอย่างที่เขียนผ่านการตรวจข้อมูล
hook และกฎสิทธิ์ชุดเดียวกับหน้า admin

## ติดตั้ง {#set-it-up}

```bash [pm]
npm install @easy-cms/plugin-mcp
```

```ts
import { mcpPlugin } from '@easy-cms/plugin-mcp'

export default defineConfig({
  // …
  apiKeys: true,
  plugins: [mcpPlugin()],
})
```

server อยู่ที่ `<routes.api>/mcp` เช่น `https://example.com/api/cms/mcp` ใช้ Streamable HTTP แบบไม่เก็บ session
จึงใช้บน hosting แบบ serverless ได้

จากนั้นสร้าง [API key](./api-keys) ให้ผู้ช่วยที่ **ตั้งค่า → API keys** และติ๊กเท่าที่จำเป็น เช่น ผู้ช่วยเขียนบทความ:
อ่าน สร้าง และแก้ไขบทความได้ แต่เผยแพร่และลบไม่ได้

## เชื่อมต่อผู้ช่วย {#connect-an-assistant}

เปลี่ยน URL และ key เป็นของคุณ

::: code-group

```bash [Claude Code]
claude mcp add --transport http easy-cms https://example.com/api/cms/mcp \
  --header "Authorization: Bearer ecms_…"
```

```json [Cursor: .cursor/mcp.json]
{
  "mcpServers": {
    "easy-cms": {
      "url": "https://example.com/api/cms/mcp",
      "headers": { "Authorization": "Bearer ecms_…" }
    }
  }
}
```

```json [VS Code: .vscode/mcp.json]
{
  "servers": {
    "easy-cms": {
      "type": "http",
      "url": "https://example.com/api/cms/mcp",
      "headers": { "Authorization": "Bearer ${input:easy-cms-key}" }
    }
  },
  "inputs": [{ "id": "easy-cms-key", "type": "promptString", "description": "Easy CMS API key", "password": true }]
}
```

```json [Claude Desktop: claude_desktop_config.json]
{
  "mcpServers": {
    "easy-cms": {
      "command": "npx",
      "args": ["mcp-remote", "https://example.com/api/cms/mcp", "--header", "Authorization: Bearer ${EASY_CMS_KEY}"],
      "env": { "EASY_CMS_KEY": "ecms_…" }
    }
  }
}
```

:::

ผู้ช่วยแต่ละตัวเปลี่ยนวิธีตั้งค่าบ่อย ให้ดูเอกสารของโปรแกรมว่าเพิ่ม MCP server แบบ remote พร้อม header อย่างไร

::: tip ผู้ช่วยไม่เห็น tool ใหม่?
client ขอรายการ tool ตอนเชื่อมต่อแล้วเก็บไว้ใช้ต่อ แม้ในแชตใหม่ หลังแก้สิทธิ์ของ key แก้ config หรืออัปเกรด Easy CMS
ให้ปิด client แล้วเปิดใหม่ (Claude Desktop: ⌘Q ปิดแค่หน้าต่างไม่พอ) ส่วน server ใช้สิทธิ์ใหม่ของ key ทันที tool ที่ key
เสียสิทธิ์ไปแล้วจึงยังแสดงอยู่ แต่เรียกแล้วจะถูกปฏิเสธ
:::

**Claude Desktop** (ทดสอบเมื่อธันวาคม 2026): เปิดไฟล์จาก **Settings → Developer → Edit Config** แต่ให้แก้ตอนที่ปิด
Claude แล้ว (⌘Q) ถ้าแก้ตอนที่ Claude เปิดอยู่ ค่าอาจถูกเขียนทับและ server จะไม่ขึ้น เมื่อเปิด Claude ใหม่ หน้าเดียวกันจะแสดง
`easy-cms` เป็น **running** ถ้าขึ้น "Server disconnected" และใน log (`~/Library/Logs/Claude/mcp-server-easy-cms.log`
บน macOS) มี `ECONNREFUSED` แปลว่าต่อ CMS ที่ URL นั้นไม่ได้ ในแอป Claude สำหรับเดสก์ท็อป server ที่เพิ่มแบบนี้ใช้ได้ใน
session ของ Claude Code ด้วย

## Tool {#the-tools}

tool ถูกสร้างตาม collection และ global และมีเฉพาะที่ key อนุญาต:

| Tool | ต้องมีสิทธิ์ | |
|---|---|---|
| `find_<collection>` | อ่าน | ดูรายการด้วย `where`, `sort`, `limit` (≤ 100), `page`, `locale` รวมฉบับร่าง |
| `get_<collection>` | อ่าน | เอกสารเดียวตาม id พร้อม relationship |
| `create_<collection>` | สร้าง | สร้างเอกสาร schema ของ input มาจาก field ของคุณ |
| `update_<collection>` | แก้ไข | แก้ field ที่ส่งมา |
| `transition_<collection>` | แก้ไข | collection ที่มี `stateMachine`: ย้ายเอกสารไปอีกสถานะด้วย `transition` (ชื่อ transition หนึ่งของมัน ซึ่งคำอธิบายของ tool แจกแจงไว้) และ `input` ถ้า transition นั้นมีฟอร์ม field สถานะเปลี่ยนได้ทางนี้ทางเดียว `create_` และ `update_` จึงไม่มี field นี้ |
| `delete_<collection>` | ลบ | ลบเอกสาร |
| `publish_<collection>`, `unpublish_<collection>` | เผยแพร่ | collection ที่มี drafts |
| `schedule_<collection>` | เผยแพร่ | เผยแพร่หรือยกเลิกภายหลัง (collection ที่มี `schedule`) เวลาต้องมีเขตเวลา เช่น `2030-01-31T09:00:00+07:00` คำตอบมี `id` ของเอกสารและ `job` ของงาน |
| `list_schedule_<collection>`, `cancel_schedule_<collection>` | เผยแพร่ | ดูเวลาที่ตั้งไว้ของเอกสารซึ่งยังไม่ถึง และยกเลิกทีละงานด้วย `job` |
| `upload_media` | สร้างใน Media | ไฟล์หนึ่งไฟล์: ชื่อใน `filename`, เนื้อไฟล์ใน `base64` และ field ของเอกสารสื่อใน `data` (`alt` และ field ที่คุณเพิ่มเอง) |
| `get_global_<slug>`, `update_global_<slug>`, `publish_global_<slug>` | อ่าน แก้ไข เผยแพร่ | Global |

- **ฉบับร่างยังเป็นฉบับร่าง** ใน collection ที่มี drafts `create_` และ `update_` จะบันทึกเป็นฉบับร่างเสมอ และไม่รับ `status`
  มีแต่ `publish_` ที่ทำให้ขึ้นเว็บ ถ้ามี `versions` ด้วย หน้าที่เผยแพร่อยู่จะไม่เปลี่ยนจนกว่าจะเผยแพร่ (ถ้าไม่มี versions
  การแก้เอกสารที่เผยแพร่แล้วเป็นฉบับร่างจะทำให้หน้านั้นออฟไลน์จนกว่าจะเผยแพร่อีกครั้ง เหมือนในหน้า admin และคำอธิบายของ tool บอกผู้ช่วยไว้แล้ว)
  คำตอบของ `update_` แบบนี้มี `status: "draft"` พร้อมหมายเหตุว่าฉบับที่เผยแพร่ยังอยู่บนเว็บ
- **Rich text** รับข้อความธรรมดา (บรรทัดว่างคือย่อหน้าใหม่) หรือ JSON ของ Tiptap
- **Relationship และ upload** รับ id ผู้ช่วยหา id ได้ด้วย `find_` หรือ `upload_media`
- **field หลายภาษา** อ่านและเขียนตาม `locale` (ถ้าไม่ระบุคือภาษาเริ่มต้น)
- ไม่มี tool สำหรับผู้ใช้และ API key ไม่ว่า key จะติ๊กอะไรไว้
- **ไม่มีอะไรถูกทิ้งเงียบๆ** argument หรือ field ที่ tool ไม่มีจะถูกปฏิเสธพร้อมบอกชื่อ เช่น
  `Invalid arguments: data.titel: unknown (use: title, body)` และไม่มีอะไรถูกบันทึก
- แต่ละ tool บอก client ว่าอ่านอย่างเดียวหรือไม่ (`readOnlyHint`) และอาจเปลี่ยนสิ่งที่ผู้เข้าชมเห็นหรือทำให้ข้อมูลหายหรือไม่
  (`destructiveHint`) client จึงถามคุณก่อนได้
- error จะกลับมาเป็นข้อความที่ผู้ช่วยนำไปแก้ได้ เช่น `Invalid data: title: is required` ส่วน error ของ
  server เอง (ฐานข้อมูลไม่ตอบ หรือบั๊กใน hook) จะอยู่ใน log และใน production ผู้ช่วยเห็นแค่ว่าทำไม่สำเร็จ
- **ไฟล์** ใหญ่ได้เท่า `upload.maxFileSize` เมื่อเป็น base64 จะใหญ่ขึ้นหนึ่งในสาม โฮสต์ที่จำกัดขนาดคำขอเองจึงอาจปฏิเสธก่อนถึงขนาดนั้น

## ตัวเลือก {#options}

| ตัวเลือก | ค่าเริ่มต้น | |
|---|---|---|
| `path` | `/mcp` | ตำแหน่งของ server ใต้ `routes.api` |
| `name` | `easy-cms` | ชื่อ server ที่ผู้ช่วยเห็น |
| `instructions` | — | คำแนะนำเพิ่มสำหรับผู้ช่วย เช่น สไตล์การเขียนของคุณ ต่อท้ายคำแนะนำในตัว |
| `collections` | ทั้งหมด | collection ที่เปิดให้เลย (key ยังเป็นคนตัดสิน) |
| `globals` | ทั้งหมด | global ที่เปิดให้เลย |

แอปจะไม่เริ่มทำงานถ้า `collections` หรือ `globals` มีชื่อที่ไม่มีอยู่จริง หรือถ้า collection `global_<slug>` กับ global `<slug>`
จะได้ tool ชื่อเดียวกัน ให้ใส่ `mcpPlugin()` ไว้หลัง plugin ที่เพิ่ม collection หรือ global

```ts
mcpPlugin({
  name: 'acme-blog',
  instructions: 'เขียนด้วยภาษาทางการ บทความต้องมีคำโปรยหนึ่งประโยค',
  collections: ['posts', 'categories', 'media'],
})
```

## ความปลอดภัย {#safety}

- ให้ผู้ช่วยแต่ละตัวมี key ของตัวเอง ที่มีสิทธิ์น้อยที่สุดและมีวันหมดอายุ อย่าให้สิทธิ์เผยแพร่และลบ เว้นแต่ต้องการให้ผู้ช่วยทำเอง
- อ่านสิ่งที่ผู้ช่วยร่างไว้ในหน้า admin ก่อนเผยแพร่ ประวัติเก็บทุกเวอร์ชันไว้
- server ไม่ดาวน์โหลด URL ที่ผู้ช่วยส่งมา การอัปโหลดต้องส่งเนื้อไฟล์มาเอง
- เพิกถอน key ที่ **ตั้งค่า → API keys** เพื่อตัดการเข้าถึงของผู้ช่วยทันที

## ขั้นต่อไป {#next-steps}

- [API keys](./api-keys): สิทธิ์ วันหมดอายุ และการเพิกถอน
- [การควบคุมสิทธิ์](./access-control): กฎที่ใช้กับผู้ช่วยด้วย

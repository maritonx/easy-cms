# เวอร์ชันและการเลิกใช้

::: info หน้านี้สอนอะไร
เลขเวอร์ชันสัญญาอะไร สัญญาครอบคลุมส่วนไหนของ Easy CMS ชื่อเก่าถูกเลิกใช้อย่างไร และแต่ละ release
ได้รับการแก้ช่องโหว่นานเท่าไร

**ควรอ่านก่อน:** [การอัปเกรด](./upgrading)
:::

Easy CMS ใช้ [semantic versioning](https://semver.org) แพ็กเกจ `@easy-cms/*`, `easy-cms` และ
`create-easy-cms` ทุกตัวออกพร้อมกันด้วยเลขเวอร์ชันเดียวกัน จึงควรอัปเกรดพร้อมกัน

## เลขเวอร์ชันสัญญาอะไร

- **ก่อน 1.0 (0.x):** minor release (0.60 → 0.61) เปลี่ยน API, config หรือคำตอบของ REST ได้
  changelog และ[คู่มืออัปเกรด](./upgrading)จะบอกว่าเปลี่ยนอะไรและต้องแก้อย่างไร ส่วน patch release
  (0.60.0 → 0.60.1) แก้บั๊กอย่างเดียว
- **ตั้งแต่ 1.0:** breaking change มีเฉพาะใน major release (1.x → 2.0) พร้อมคู่มืออัปเกรด
  minor release เพิ่มความสามารถ ส่วน patch release แก้บั๊ก

## สัญญาครอบคลุมอะไร

| ครอบคลุม | ไม่ครอบคลุม |
| --- | --- |
| `@easy-cms/core` และ `@easy-cms/core/plugin`: สิ่งที่ export และ type | `@easy-cms/core/internal` และ `@easy-cms/drizzle` ที่แพ็กเกจใช้ร่วมกัน |
| option ของ config ที่คุณตั้ง และรูปร่างของ `cms.config` ตามเอกสาร | ค่าเริ่มต้นที่เติมใน `cms.config` ซึ่งอาจเพิ่มขึ้น |
| [Local API](/th/reference/local-api) | `cms.db`: adapter ที่อยู่ใต้กฎสิทธิ์และ hook |
| route ของ REST และคำตอบ, `code` ของ error | `<api>/admin/ui/*` ที่หน้า admin ใช้อย่างเดียว |
| คำสั่ง CLI และ option | หน้าตาและข้อความของ admin |
| ข้อมูลของคุณ: การอัปเกรดจะ migrate ไปข้างหน้า | สมาชิกที่ติด `@internal` ซึ่งไม่อยู่ใน type ที่เผยแพร่ |
| adapter และ option | [แพ็กเกจทดลอง](#experimental) |

ทุกการเปลี่ยนแปลงถูกทดสอบกับฐานข้อมูลที่สร้างด้วย release เก่า (ตั้งแต่ 0.10) และ release ล่าสุด ทั้ง SQLite
และ Postgres: migrate ด้วย `easy-cms migrate` แล้วอ่านเอกสาร version และไฟล์กลับมาได้ครบ

การแก้ช่องโหว่อาจทำให้สิ่งที่อยู่ใต้สัญญาเปลี่ยนไปได้ เมื่อไม่มีทางอื่น changelog จะบอกไว้

## แพ็กเกจทดลอง {#experimental}

[`@easy-cms/plugin-ecommerce`](./ecommerce), [`@easy-cms/plugin-analytics`](./analytics),
[`@easy-cms/plugin-graphql`](./graphql), [`@easy-cms/plugin-mcp`](./mcp) และ
[`@easy-cms/plugin-social`](./social) ใช้เลขเวอร์ชันเดียวกันแต่ไม่อยู่ใต้สัญญา option, endpoint และข้อมูลอาจเปลี่ยนใน minor release ได้ แม้หลัง 1.0 หน้าเอกสารและ README ของแต่ละตัวมีป้ายบอกไว้ด้านบน

แพ็กเกจจะออกจากรายการนี้ใน minor release เมื่อครบทุกข้อ:

1. **ทดสอบกับของจริงแล้ว:** บริการหรือ client จริง (Stripe, client GraphQL พร้อม codegen, MCP client เช่น
   Claude Desktop) และบันทึกผลไว้ใน issue
2. **นิ่งแล้ว:** ไม่มีการเปลี่ยนแบบ breaking ติดกัน 3 minor release และนานอย่างน้อย 4 สัปดาห์ ทั้งสองอย่างนับจากวันที่ตรวจ
   option, endpoint และข้อมูลของแพ็กเกจนั้นจบ และเริ่มนับใหม่เมื่อมีการเปลี่ยนแบบ breaking
3. **ครอบคลุม:** ทุก option ที่มีในเอกสารมีเทสต์ใน CI ที่จะล้มเมื่อ option นั้นไม่ทำงาน

changelog และ[คู่มืออัปเกรด](./upgrading)จะบอกเมื่อแพ็กเกจออกจากรายการ หลังจากนั้นสัญญาด้านบนครอบคลุมแพ็กเกจนั้นด้วย

plugin สองตัวในรายการนี้สร้างชื่อจาก config ของคุณ เมื่อออกจากรายการแล้ว สัญญาครอบคลุมชื่อเหล่านั้นด้วย:

| Plugin | ครอบคลุม | ไม่ครอบคลุม |
| --- | --- | --- |
| MCP | ชื่อ tool และ argument | คำอธิบายและข้อความอื่นที่เขียนให้ผู้ช่วยอ่าน |
| GraphQL | ชื่อ type, field, query, mutation และ argument, รหัสของ error | ข้อความของ error |

การเพิ่ม tool, type, field หรือ argument ที่ไม่บังคับ ไม่ถือเป็น breaking change

งานที่ยังเหลืออยู่ใน [milestone Stable plugins](https://github.com/maritonx/easy-cms/milestone/19)
ยกเว้น plugin โซเชียล ซึ่งยังอยู่ในรายการนี้ต่อไปก่อน

## การเลิกใช้ {#deprecations}

เมื่อชื่อใดเปลี่ยนใน minor release ชื่อเดิมยังใช้ได้จนถึง major ถัดไป และขึ้นคำเตือน**ครั้งเดียวต่อ process**
พร้อมรหัส:

```
(node:4242) [EASY_CMS_DEP001] DeprecationWarning: POST <api>/users/login is now <api>/auth/login; the old path works through 1.x.
```

คำเตือนเป็น deprecation warning ของ Node.js จึงใช้ flag ของ Node ได้:

- `node --no-deprecation` ซ่อนคำเตือน
- `node --throw-deprecation` ทำให้เป็น error ใช้ใน CI เพื่อหาว่ายังมีอะไรใช้ชื่อเก่าอยู่
- `node --trace-deprecation` แสดงว่าแต่ละคำเตือนมาจากไหน

ตั้งผ่าน `NODE_OPTIONS` ได้ เช่น `NODE_OPTIONS=--throw-deprecation npm test`

option ของ config เป็นข้อยกเว้นก่อน 1.0: option ที่เปลี่ยนชื่อจะหยุดการเริ่มทำงานและบอกชื่อใหม่แทน
(``admin.siteUrl: is now `siteURL` ``) เพราะแก้ config ได้เร็ว และ option ที่ถูกข้ามไปจะไม่ทำอะไรเลยโดยไม่มีใครรู้

### รายการที่เลิกใช้ตอนนี้

| รหัส | เดิม | ใหม่ | ถอดออก |
| --- | --- | --- | --- |
| `EASY_CMS_DEP001` | `<api>/users/<action>` (`login`, `me`, `init`, …) | `<api>/auth/<action>` | 2.0 |
| `EASY_CMS_DEP002` | `POST <api>/globals/<slug>` | `PATCH` | 2.0 |
| `EASY_CMS_DEP003` | `?fallback-locale=` | `?fallbackLocale=` | 2.0 |
| `EASY_CMS_DEP004` | `easy-cms create-admin` | `easy-cms admin:create` | 2.0 |
| `EASY_CMS_DEP005` | `easy-cms run-scheduled` | `easy-cms jobs:run` | 2.0 |
| `EASY_CMS_DEP006` | field ชื่อ `constructor` หรือ `prototype` | ชื่ออื่น | 2.0 |
| `EASY_CMS_DEP007` | มี after hook, webhook หรือ `httpCache.purge` แต่ไม่ได้ตั้ง `outbox` ใน config | `outbox: true` หรือ `outbox: false` | 2.0 เปิด [outbox](./hooks#outbox) เป็นค่าปริยาย |
| `EASY_CMS_DEP008` | Node.js เก่ากว่า 24.11 | Node.js 24.11 ขึ้นไป | 2.0 |
| `EASY_CMS_DEP009` | webhook ที่มี `secret` และยังได้รับ `x-easy-cms-signature` | `x-easy-cms-signature-v2` แล้วตั้ง [`legacySignature: false`](./webhooks#the-old-signature) | 2.0 |
| `EASY_CMS_DEP010` | เผยแพร่ทั้งที่ field ที่ localized และ `required` ว่างในภาษาเริ่มต้น โดยไม่ได้ตั้ง `requiredLocales` ใน config | [`requiredLocales`](./localization#required): `'default'` หรือ `'written'` | 2.0 ใช้ `'default'` เป็นค่าปริยาย |
| `EASY_CMS_DEP011` | การแก้ที่พาเอกสารออกนอก query ที่ `access.update` ให้ผู้ใช้คนนั้น โดย collection ไม่ได้ตั้ง `checkAfterUpdate` | [`access.checkAfterUpdate`](./access-control#check-after-update): `true`, `false` หรือฟังก์ชันสำหรับกฎที่ขึ้นกับสถานะ | 2.0 ใช้ `true` เป็นค่าปริยาย และตอบ `403` |

`EASY_CMS_DEP007` ถึง `EASY_CMS_DEP009` เตือนตอนเซิร์ฟเวอร์เริ่ม ส่วน `EASY_CMS_DEP010` และ `EASY_CMS_DEP011` เตือนตอนที่เกิดขึ้น ครั้งเดียวต่อ collection หรือ global
`EASY_CMS_DEP011` จับได้ไม่ครบทุกกรณี: กฎที่ใช้ `like` หรือดูแถวใน list หรือเอกสารที่ลิงก์ไว้ มีแต่ฐานข้อมูลที่ตอบได้ ก่อนอัปเกรดจึงควรไล่ดู collection ที่ `access.update` คืน query
`EASY_CMS_DEP007` นับ after hook ของ plugin ด้วย จึงอาจเห็นทั้งที่ไม่ได้เขียน hook เอง
บน Node.js ที่เก่ากว่า `--throw-deprecation` จะหยุดที่ `EASY_CMS_DEP008` จึงให้ใช้บน Node.js 24.11 ขึ้นไป

### ใน plugin ของคุณ

`warnDeprecated(code, message)` จาก `@easy-cms/core` (หรือ `@easy-cms/core/plugin`) ทำแบบเดียวกันกับชื่อของคุณเอง
ให้ใช้รหัสของคุณเอง:

```ts
import { warnDeprecated } from '@easy-cms/core/plugin'

export function acmePlugin(options: { apiKey?: string; key?: string }) {
  if (options.key !== undefined)
    warnDeprecated('ACME_DEP001', '`acmePlugin({ key })` is now `apiKey`; `key` goes in 2.0.')
  const apiKey = options.apiKey ?? options.key
  // …
}
```

## การแก้ช่องโหว่

การแก้ช่องโหว่ออกให้ minor release ล่าสุด ตั้งแต่ 1.0 major ก่อนหน้าจะได้รับด้วยเป็นเวลาหกเดือนหลัง major
ใหม่ออก แจ้งช่องโหว่ตาม[นโยบายความปลอดภัย](https://github.com/maritonx/easy-cms/blob/main/SECURITY.md)

## ขั้นต่อไป

- [การอัปเกรด](./upgrading): แต่ละ release เปลี่ยนอะไร
- [Backup และการอัปเกรด](./backups): backup ก่อน deploy เวอร์ชันใหม่

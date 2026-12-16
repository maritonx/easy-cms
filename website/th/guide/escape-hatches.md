# Escape hatches {#escape-hatches}

::: info หน้านี้สอนอะไร
ทุกจุดที่โค้ด TypeScript ของคุณเข้ามาทำแทน Easy CMS ได้: route, hook, event, job, คำสั่ง, ตาราง, หน้าจอใน admin
และหน้าลึกๆ บน collection ขนาดใหญ่ รวมถึงจุดไหนบ้างที่ข้ามกฎสิทธิ์

**ควรอ่านก่อน:** [การตั้งค่า](./configuration), [สิทธิ์การเข้าถึง](./access-control)
:::

Easy CMS ให้ collection, API และ admin จาก config ไฟล์เดียว ส่วนที่ไม่พอ คุณเขียนเองได้ในโปรเจกต์เดียวกัน
และยังใช้ผู้ใช้ role และข้อมูลชุดเดียวกัน หน้านี้รวมทุกทางไว้

หลักที่อยู่เบื้องหลัง: ทางปกติผ่าน[กฎสิทธิ์](./access-control)ของคุณทุกที่ ทางข้ามกฎมีอยู่ แต่เห็นได้ในโค้ด
(`overrideAccess` ด้านล่าง) ไม่เกิดขึ้นโดยไม่ตั้งใจ

## ฝั่งเซิร์ฟเวอร์ {#on-the-server}

| ต้องการ | ใช้ | |
|---|---|---|
| route ของคุณเอง: รายงาน, webhook รับชำระเงิน, การนำเข้า | `endpoints` พร้อม `access` | [Endpoints](./plugins#endpoints) |
| การเขียนหลายครั้งที่ต้องเกิดทั้งหมดหรือไม่เกิดเลย | `cms.transaction()` | [Transaction](./local-api#transactions) |
| join, ยอดรวม และ query ที่ Local API ทำไม่ได้ | `` cms.sql`…` `` | [SQL ดิบ](./local-api#raw-sql) |
| โค้ดที่รันเมื่อบันทึก ลบ หรืออ่านเอกสาร | collection hooks | [Hooks](./hooks) |
| after-hook และ webhook ที่เกิดเฉพาะเมื่อการบันทึกสำเร็จจริง | `outbox: true` | [Outbox](./hooks#outbox) |
| หา user หรือ context (tenant, เว็บไซต์) ของแต่ละ request | `onRequest` | [Multi-tenant](./multi-tenant) |
| แก้ทุก response ของ API (header, log) | `onResponse` | [ตัวเลือกของ config](/th/reference/config#top-level) |
| ส่ง error ออกไป (เช่น Sentry) หรือส่ง body ของ error เอง | `onError` | [ตัวเลือกของ config](/th/reference/config#top-level) |
| ปุ่มใน admin ที่รันโค้ดฝั่งเซิร์ฟเวอร์ของคุณ | `actions` | [Actions](./actions) |
| งานตามตารางเวลา ที่ลองใหม่เมื่อล้มเหลว | `jobs` | [Jobs](./jobs) |
| event ของคุณเอง (`order.paid`) ส่งไป webhook และ listener | `events`, `cms.emit()`, `cms.on()` | [Event ของคุณเอง](./webhooks#your-own-events) |
| ให้หน้าเว็บตามการเปลี่ยนแปลงทันทีที่บันทึก | `realtime: true`, `subscribe()` | [Realtime](./realtime) |
| คำสั่ง `easy-cms <command>` ของคุณเอง | `cliCommands` | [CLI](./cli#commands-from-plugins) |
| SQL ของคุณเองใน migration: ตาราง, view, index | `migrate:create --empty` | [CLI](./cli#empty-migrations) |
| ย้ายข้อมูลระหว่างที่ schema เปลี่ยน | `migrate:create --data` | [CLI](./cli#data-migrations) |
| เนื้อหาตัวอย่างหรือเนื้อหาเริ่มต้น | `easy-cms seed` | [CLI](./cli#seed) |
| ชนิด field ที่มีช่องกรอกของตัวเอง | `defineFieldType()` | [ชนิด field ของคุณเอง](./field-types) |
| หลายอย่างข้างบนรวมเป็นชิ้นเดียว | plugin: `(config) => config` | [เขียน plugin เอง](./plugins#writing-a-plugin) |

ทุกตัวได้ `cms` ซึ่งคือ [Local API](./local-api) โค้ดของคุณจึงอ่านเขียนเนื้อหาแบบเดียวกับ admin และ REST

## ตารางของคุณเอง {#your-own-tables}

Easy CMS สร้างและแก้เฉพาะตารางที่มี prefix ของมัน (`ecms_`) ตารางของแอปคุณจึงอยู่ในฐานข้อมูลเดียวกันได้
ดู[ใช้ฐานข้อมูลร่วมกับแอปของคุณ](./databases#sharing-a-database-with-your-app)

- **ข้อมูลที่อยากให้ Easy CMS ดูแล** (กฎสิทธิ์, hook, admin, REST): ทำเป็น collection
  `admin: { group: false }` ซ่อนจากเมนู
- **ตารางที่ใช้แค่ในโค้ดของคุณ:** สร้างใน migration ของคุณเอง (`easy-cms migrate:create <name> --empty`)
  จะได้สร้างพร้อมตารางอื่นทุกที่ที่ deploy แล้ว query ด้วย `` cms.sql`…` `` (หรือ client ของคุณเอง)
  Easy CMS ไม่ใส่กฎสิทธิ์หรือ hook ให้ตารางที่ไม่ใช่ collection

## ประสิทธิภาพ {#performance}

list ที่ช้าบน collection ขนาดใหญ่ส่วนใหญ่มีทางออกที่ไม่ต้องเขียนโค้ดเอง

| ช้าเพราะ | ใช้ | |
|---|---|---|
| หน้า archive, feed และการ export ไล่หน้าลึกตามเลขหน้า | `cursor` แทน `page` ทุกหน้าเร็วเท่าหน้าแรก | [ผลของ find](./local-api#find-results) |
| ทุก list นับเอกสารที่ตรงทั้งหมด เพื่อยอดรวมที่ไม่มีใครดู | `count: false` (REST `?count=false`) | [ผลของ find](./local-api#find-results) |
| API client ขอหน้าที่ 5,000 | `maxPage` | [ตัวเลือกของ config](/th/reference/config#top-level) |
| กรองด้วยค่าในบล็อก | computed field แบบ stored ที่มี `index: true` | [ค้นในบล็อก](./fields#queries-inside-blocks-on-large-collections) |

request แต่ละแบบใช้เวลาเท่าไรที่ 1,000,000 บทความ ดูได้ที่[ฐานข้อมูล](./databases#performance)

### หน้าลึกแบบระบุเลขหน้า: เลือก id ก่อน {#deep-pages}

ถ้ายังต้องใช้เลขหน้าลึกๆ บน collection ขนาดใหญ่ เช่น รายงาน หรือ list ในแอปของคุณเอง ฐานข้อมูลต้องอ่านและข้ามทุกเอกสาร
ก่อนหน้านั้น ให้เลือก id ของหน้าจาก index ก่อนด้วย SQL แล้วค่อยอ่านเอกสารเหล่านั้นด้วย `find` ถ้าเรียงตามค่าเริ่มต้น
(`-createdAt`) `find` ทำแบบนี้ให้อยู่แล้ว (1.66) ขั้นตอนด้านล่างใช้กับลำดับอื่น เช่น เรียงตามวันที่ publish

1. ใน migration ของคุณเอง (`easy-cms migrate:create deep-pages --empty`) เพิ่ม index ที่เรียงตามลำดับของ list
   ปิดท้ายด้วย `id` เฉพาะเอกสารที่ list แสดง

   ```sql
   CREATE INDEX ecms_posts_published_at_id_idx
     ON ecms_posts (published_at DESC, id DESC)
     WHERE status = 'published';
   ```

2. อ่านหนึ่งหน้า

   ```ts
   const limit = 20
   const rows = await cms.sql<{ id: number }>`
     SELECT id FROM ecms_posts
     WHERE status = 'published'
     ORDER BY published_at DESC, id DESC
     LIMIT ${limit} OFFSET ${(page - 1) * limit}`
   const { docs } = await cms.find('posts', {
     where: { id: { in: rows.map((row) => row.id) } },
     sort: '-publishedAt',
     limit,
   })
   ```

การข้ามเอกสารก่อนหน้าจึงเกิดใน index ซึ่งเก็บแค่วันที่กับ id และอ่านเอกสารเต็มเฉพาะของหน้านั้น พร้อม relationship, locale และ
hook แบบที่ `find` ให้ SQL ชุดเดียวกันใช้ได้ทั้ง SQLite และ Postgres ถ้าไม่มี index อาจไม่เร็วกว่า `find({ page })` เลย
ส่วนจำนวนหน้าใช้ `await cms.count('posts')`

- **SQL ต้องบอกสิ่งเดียวกับที่ `find` ทำ** `ORDER BY` คือ sort ของ list ตามด้วย `id DESC` ซึ่ง `find` ใช้เรียงเอกสารที่ค่าเท่ากัน
  และ `WHERE` ต้องมีทุกเงื่อนไขของ list: `status = 'published'` ใน collection ที่มี drafts และตัวกรองของ list เอง
- **`cms.sql` ข้ามกฎสิทธิ์** ใช้วิธีนี้กับ list ที่ทุกคนอ่านได้ เช่น บทความที่ publish แล้ว หรือกับโค้ดของคุณในฐานะระบบ
  ถ้าเป็นการอ่านแทนผู้ใช้ที่มีกฎ read เป็น where query SQL จะเลือก id ที่เขาอ่านไม่ได้มาด้วย `find` ด้วย user ของเขาจะตัดออก
  และหน้าจะได้เอกสารไม่ครบ ให้เขียนเงื่อนไขของเขาลงใน SQL หรือใช้ `cursor`

## ในหน้า admin {#in-the-admin}

admin เป็นแอปที่ build มาแล้ว ขยายด้วย **Web Components** จึงใช้ framework ไหนก็ได้ (Vue, React, Svelte หรือไม่ใช้เลย)
`easy-cms build:admin` compile component เป็น ES module ไฟล์เดียว

| ต้องการ | ใช้ | |
|---|---|---|
| ช่องกรอกของคุณเองแทนของ field หรือกล่องใต้ field | `admin.component`, `admin.after` | [Admin components](./plugins#admin-components) |
| กล่องในคอลัมน์ข้างของหน้าแก้ไข | `admin.sidebar` | [Admin components](./plugins#admin-components) |
| ของคุณเองข้างปุ่มบันทึก หรือเหนือรายการ (ตัวกรองของคุณเอง) | `admin.edit.header`, `admin.list.header` | [เหนือรายการ](./plugins#list-header) |
| แสดงรายการในแบบของคุณ (การ์ด แผนที่) แทนตาราง | `admin.list.layouts` | [layout ของรายการ](./plugins#list-layouts) |
| ฟอร์มแก้ไขของคุณเอง (เป็นขั้นตอน) แทนฟอร์มของ admin | `admin.edit.component` | [แทนฟอร์ม](./plugins#edit-component) |
| ปุ่มเหนือรายการที่รันโค้ดของคุณกับทั้ง collection (**ซิงก์ตอนนี้**) | `listActions` | [ปุ่มเหนือรายการ](./actions#list-actions) |
| หน้าของคุณเอง (POS, สต็อก, อนุมัติ) ใน `/admin` | `admin.pages` | [หน้าของ plugin และกล่องบนแดชบอร์ด](./plugins#pages-and-dashboard-panels) |
| กล่องบนแดชบอร์ด | `admin.dashboard` | [หน้าของ plugin และกล่องบนแดชบอร์ด](./plugins#pages-and-dashboard-panels) |
| สิ่งที่ element ได้รับและส่งกลับ | `value`, `api()`, `change`… | [สิ่งที่ element ได้รับ](./plugins#what-the-element-receives) |
| เขียน component เหล่านั้นด้วย Vue, React หรือ Svelte | `easy-cms build:admin` | [Vue, React หรือ Svelte](./plugins#frameworks) |
| แอป admin ของคุณเองแทนหน้านี้ | `admin: { enabled: false }` | [ปิดหน้า admin](./admin#turning-it-off) |

หน้าของคุณเองฝังแอปอื่นของคุณใน `<iframe>` ได้ด้วย

## การข้ามกฎสิทธิ์ {#going-around-access-rules}

Local API เชื่อโค้ดของคุณ: `cms.find()`, `cms.update()` และอื่นๆ ข้ามกฎสิทธิ์ เว้นแต่จะส่ง user มา

```ts
// โค้ดของคุณในฐานะระบบ: ไม่มีกฎสิทธิ์
await cms.update('orders', id, { status: 'paid' })

// ทำแทนผู้ใช้คนหนึ่ง: ใช้กฎสิทธิ์ของเขา
await cms.update('orders', id, { status: 'paid' }, { user, overrideAccess: false })
```

ใน endpoint หรือ action ให้ส่ง `{ user, overrideAccess: false }` ทุกครั้งที่ request มาจากคน
เขาจะทำในนั้นไม่ได้ในสิ่งที่ admin และ REST ไม่ให้เขาทำ

`cms.sql` ข้ามกฎสิทธิ์เสมอ รวมถึง hook การตรวจข้อมูล และเวอร์ชัน ใช้กับรายงานและตารางของคุณเอง
และตรวจว่าใครเป็นคนขอก่อนรันแทนใคร

## ขั้นต่อไป {#next-steps}

- [Plugins](./plugins): รวม escape hatch ของคุณเป็นแพ็กเกจไว้ใช้หลายโปรเจกต์
- [Hooks](./hooks): ลำดับการรันของ hook และสิ่งที่ต้องระวัง
- [Local API](./local-api): ทุก method ที่โค้ดของคุณเรียกได้

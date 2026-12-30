# ฉบับร่าง เวอร์ชัน และการตั้งเวลา {#drafts-versions-scheduling}

::: info หน้านี้สอนอะไร
ฉบับร่าง ประวัติเวอร์ชันและการย้อนกลับ และการเผยแพร่หรือยกเลิกตามเวลาที่ตั้ง

**ควรอ่านก่อน:** [การตั้งค่า](./configuration)
:::

<Screenshot name="edit" alt="บทความพร้อมกล่องการเผยแพร่และประวัติ" />

```ts
{ slug: 'posts', drafts: true, fields: [/* … */] }
```

collection (หรือ global) ที่มี `drafts: true` จะได้ `status` เป็น `draft` หรือ `published` เอกสาร
ใหม่เริ่มต้นเป็นฉบับร่าง (draft)

- **ฉบับร่างไม่จำเป็นต้องครบถ้วน:** จะไม่บังคับ `required` ขณะที่ `status` เป็น `draft` แต่ยังคง
  ตรวจสอบ type
- **การเผยแพร่จะตรวจสอบทุกอย่าง**
- **การอ่านจะคืนเฉพาะเอกสารที่เผยแพร่แล้ว** เว้นแต่จะส่ง `draft: true`: ได้แก่ `find`, `findById`,
  `count`, relationship ที่ถูก populate และ REST API ผ่าน REST นั้น `?draft=true` ใช้ได้เฉพาะ
  ผู้ใช้ที่เข้าสู่ระบบแล้ว
- **global ที่ยังไม่เผยแพร่จะอ่านได้เป็นค่าว่าง** คือได้ค่าเริ่มต้นของแต่ละช่องกับ `status: 'draft'`
  log จะบอกชื่อ global นั้นหนึ่งครั้ง จึงรู้ได้ว่าทำไมส่วนหัวหรือส่วนท้ายของเว็บว่าง

```ts
await cms.find('posts') // published only
await cms.find('posts', { draft: true }) // everything
await cms.update('posts', id, { status: 'published' }) // publish
await cms.update('posts', id, { status: 'draft' }) // unpublish
await cms.updateGlobal('site', { name: 'My site', status: 'published' }) // save and publish a global
```

ในหน้า admin ฉบับร่างจะมีปุ่ม **Save draft** และ **Publish** ส่วนเอกสารที่เผยแพร่แล้วจะมี **Save** (ยังคง
เผยแพร่อยู่) และ **Unpublish**

ถ้าไม่เปิด versions เอกสารจะมีสำเนาเดียว การบันทึกเอกสารที่เผยแพร่แล้วเป็นฉบับร่างจะยกเลิกการเผยแพร่เอกสารนั้น
เปิด versions เพื่อแก้ไขฉบับร่างได้โดยที่เวอร์ชันที่เผยแพร่ยังแสดงบนเว็บตามเดิม

## เวอร์ชัน {#versions}

```ts
{ slug: 'posts', drafts: true, versions: true, fields: [/* … */] }
// or versions: { keep: 100 } — versions kept per document (default 50)
```

เมื่อเปิด `versions` การบันทึกเอกสาร (หรือ global) ทุกครั้งจะถูกเก็บเป็นเวอร์ชัน:

- **ประวัติ:** ดูรายการเวอร์ชัน ดูเอกสารตามที่เคยเป็นในตอนนั้น และ **กู้คืน** เวอร์ชันใดก็ได้ การกู้คืนจะบันทึก
  เนื้อหาเดิมเป็นเวอร์ชันใหม่ และถ้า collection มีฉบับร่าง จะกู้คืนเป็นฉบับร่าง
- **แยกฉบับร่าง** (เมื่อมี `drafts: true`): การบันทึกฉบับร่างของเอกสารที่ **เผยแพร่แล้ว** จะเก็บฉบับร่างไว้เป็น
  เวอร์ชัน เว็บยังแสดงเนื้อหาที่เผยแพร่อยู่จนกว่าจะกดเผยแพร่อีกครั้ง การอ่านด้วย `draft: true` (หน้า admin,
  preview) จะได้ฉบับร่างที่รอเผยแพร่
- **ยกเลิกการเผยแพร่** เป็นคำสั่งแยก และฉบับร่างที่รอเผยแพร่ **ทิ้ง** ได้เพื่อกลับไปใช้เนื้อหาที่เผยแพร่อยู่
  ฉบับร่างที่ทิ้งแล้วยังอยู่ในประวัติ

```ts
await cms.update('posts', id, { title: 'New title', status: 'draft' }) // live post unchanged
await cms.findById('posts', id) // the published post
await cms.findById('posts', id, { draft: true }) // the pending draft
await cms.update('posts', id, { status: 'published' }) // publish the draft
await cms.discardDraft('posts', id) // or throw it away
await cms.unpublish('posts', id) // take the post off the site

const { docs } = await cms.findVersions('posts', id) // newest first: id, status, latest, author, createdAt
const version = await cms.findVersion('posts', id, docs[1].id) // { ..., data }
await cms.restoreVersion('posts', id, docs[1].id)
```

global มีเมธอดชุดเดียวกัน ได้แก่ `findGlobalVersions`, `findGlobalVersion`, `restoreGlobalVersion`,
`unpublishGlobal` และ `discardGlobalDraft`

ในหน้า admin เอกสารที่มี versions จะมีแผง **History** เอกสารที่เผยแพร่แล้วและมีฉบับร่างรอเผยแพร่จะแสดง
**Unpublished changes** พร้อมปุ่ม **Publish changes**, **Save draft**, **Discard changes** และ **Unpublish**

ข้อควรรู้:

- เฉพาะผู้ใช้ที่มีสิทธิ์ **แก้ไข** เอกสารเท่านั้นที่อ่านเวอร์ชันได้ เพราะเวอร์ชันมีเนื้อหาที่ยังไม่เผยแพร่
- เวอร์ชันเก็บในตารางเดียว (`ecms_document_versions`) ซึ่งถูกเพิ่มเมื่อ collection หรือ global แรกเปิด versions
  ใน production การเปลี่ยนแปลงนี้ต้องใช้ migration เหมือนการเปลี่ยน schema อื่นๆ
- ตัวกรอง `where` และการเรียงลำดับใช้กับเนื้อหาที่เผยแพร่อยู่ ฉบับร่างที่รอเผยแพร่จะแสดงในผลลัพธ์ แต่จะไม่ถูกใช้
  เป็นเงื่อนไขในการค้นหา
- field ที่ซ่อนอยู่ (เช่น password hash) จะไม่ถูกเก็บในเวอร์ชัน

## การตั้งเวลาเผยแพร่ {#scheduled-publishing}

```ts
{ slug: 'posts', drafts: true, schedule: true, fields: [/* … */] }
```

`schedule` ช่วยให้ผู้แก้ไขเนื้อหาตั้งเวลาเผยแพร่หรือยกเลิกการเผยแพร่ได้ (หน้า admin จะมีปุ่ม **Schedule**)
เมื่อเปิด versions การเผยแพร่ตามเวลาที่ตั้งไว้จะนำฉบับร่างที่รอเผยแพร่ขึ้นแสดงบนเว็บ

หน้า admin บอกสิ่งที่รออยู่ทุกที่ที่มีสถานะ (หน้าแก้ไข หน้ารายการ ปฏิทิน และแดชบอร์ด): **ตั้งเวลาแล้ว · 1 พ.ย. 09:00**
สำหรับฉบับร่างที่รอเผยแพร่ และข้าง **เผยแพร่แล้ว** จะมี **มีการแก้ไขที่ยังไม่เผยแพร่**, **จะเผยแพร่ · …** หรือ **จะเลิกเผยแพร่ · …**
ในหน้าแก้ไข คลิกวันที่เพื่อเปิดการตั้งเวลาแล้วแก้หรือยกเลิกได้ และเมนูสถานะของหน้ารายการมีตัวเลือก **ตั้งเวลาแล้ว**

```ts
await cms.schedule('posts', id, { action: 'publish', at: '2026-10-01T09:00:00+07:00' })
await cms.findSchedule('posts', id) // pending jobs, soonest first
await cms.cancelSchedule('posts', id, jobId)
```

เอกสารที่ field `required` ยังว่างก็ตั้งเวลาได้ หน้า admin จะบอกทันทีว่าต้องกรอกอะไรก่อนถึงเวลา และปรับรายการทุกครั้งที่บันทึก
ในโค้ดคือ `missing` ของงาน จาก `schedule` และ `findSchedule`:

```ts
const job = await cms.schedule('posts', id, { action: 'publish', at })
job.missing // [{ field: 'summary', message: 'is required', rule: 'required' }] หรือไม่มีค่านี้
```

ถ้าถึงเวลาแล้วยังว่าง เอกสารจะไม่ถูกเผยแพร่ และงานถูกเก็บไว้เป็นงานที่ล้มเหลว `missing` ไม่ได้รัน hook ของคุณ
field ที่ hook `beforeValidate` เติมให้ตอนเผยแพร่จึงอยู่ในรายการด้วย

การตั้งเวลาคำสั่งเดิมซ้ำจะแทนที่งานที่รออยู่ ส่วน global มี `scheduleGlobal`,
`findGlobalSchedule` และ `cancelGlobalSchedule`

**ใครเป็นผู้รันงาน** server ที่รันต่อเนื่อง (Nuxt, `easy-cms serve`, Next.js ที่ host เอง)
จะตรวจสอบทุกนาที บนแพลตฟอร์ม serverless ไม่มีอะไรรันค้างไว้ จึงต้องเรียก endpoint ของงาน
จาก cron:

```json
// vercel.json — Vercel Cron sends Authorization: Bearer $CRON_SECRET
{ "crons": [{ "path": "/api/cms/jobs/run", "schedule": "* * * * *" }] }
```

แพลน Hobby ของ Vercel รัน cron ได้วันละครั้ง ใช้ GitHub Actions ที่ตั้งเวลาไว้เรียก endpoint ให้ถี่กว่านั้นได้ฟรี
(GitHub อาจเริ่มช้าไปไม่กี่นาที):

```yaml
# .github/workflows/jobs.yml — secret CRON_SECRET และ variable SITE_URL
on:
  schedule: [{ cron: '*/10 * * * *' }]
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - run: >
          curl --fail-with-body -sS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}"
          "${{ vars.SITE_URL }}/api/cms/jobs/run"
```

ตั้งค่า `CRON_SECRET` (หรือ `cronSecret` ใน config) เป็นข้อความสุ่มยาวอย่างน้อย 32 ตัวอักษร
admin ที่เข้าสู่ระบบแล้วก็เรียกได้เช่นกันด้วย `POST` (ลิงก์จึงสั่งรันงานแทน admin ไม่ได้) และ
`npx easy-cms jobs:run` จะรันงานที่ถึงเวลาหนึ่งครั้งจาก cron ใดก็ได้ ถ้าฐานข้อมูลไม่ตอบ (การเชื่อมต่อหลุด หรือหมดเวลา)
งานจะถูกลองใหม่อีกสองครั้งห่างกันไม่กี่วินาที งานที่ยังล้ม หรือล้มเพราะตัวเอกสาร (เช่น การเผยแพร่ที่ไม่ผ่านการตรวจสอบ)
จะถูกบันทึก log และเก็บไว้เป็นงานที่ล้มพร้อมข้อความ error และสาเหตุ การรันเดียวกันนี้จะลองส่ง[webhook](./webhooks#delivery)ที่เคยล้มเหลวใหม่ด้วย
หน้า **ตั้งค่า → งานเบื้องหลัง** แสดงรายการที่รอ กำลังรัน หรือไม่สำเร็จ งานที่ล้มมีปุ่ม **ลองใหม่** สำหรับผู้ดูแลทั้งระบบ
(ถ้าถูกปฏิเสธเพราะตัวเอกสาร ให้แก้เอกสารก่อน) และรัน[งานเบื้องหลัง](./jobs)ของคุณเองด้วย

## ขั้นต่อไป {#next-steps}

- [ตัวอย่างสด (live preview)](./live-preview): ดูตัวอย่างฉบับร่างบนหน้าเว็บจริง
- [Webhooks](./webhooks): แจ้งบริการอื่นเมื่อเผยแพร่

# อ้างอิง Local API {#local-api-reference}

ทุก method ของ object `cms` ที่ได้จาก `useEasyCMS()` (Nuxt), `getEasyCMS(config)` (Next.js) หรือ
`createEasyCMS(config)` มีเทสต์ตรวจรายการนี้กับ class `EasyCMS` ตัวอย่างดูได้ที่ [Local API](/th/guide/local-api)

Local API เชื่อผู้เรียกและข้ามกฎสิทธิ์ ส่ง `{ user, overrideAccess: false }` เพื่อใช้กฎสิทธิ์เหมือน REST API

## ตัวเลือก {#options}

| ตัวเลือก | ใช้กับ | |
|---|---|---|
| `overrideAccess` | ทุก method | `false` ใช้กฎสิทธิ์ของ `user` ค่าเริ่มต้น `true` |
| `user` | ทุก method | ผู้ใช้ที่ใช้ตรวจสิทธิ์ `null` คือไม่ได้ login |
| `context` | ทุก method | เรื่องอื่นนอกจากผู้ใช้ของการเรียก เช่น tenant ส่งให้กฎสิทธิ์ hook และ `filterOptions` ได้จาก `forRequest` หรือกำหนดเอง |
| `depth` | การอ่านและเขียน | จำนวนชั้นของ relationship ที่ populate ค่าเริ่มต้น 1 สูงสุด 3 |
| `locale` | การอ่านและเขียน | ภาษาของเนื้อหา หรือ `'all'` เพื่อได้ `{ [locale]: value }` ค่าเริ่มต้นคือภาษาเริ่มต้น |
| `draft` | การอ่าน | รวมฉบับร่าง ค่าเริ่มต้นคืนเฉพาะที่เผยแพร่แล้ว |
| `fallbackLocale` | การอ่าน | ใช้ค่าจากภาษาเริ่มต้นเมื่อค่าว่าง ค่าเริ่มต้นตาม `localization.fallback` |
| `where` | `find`, `count` | ตัวกรอง: `{ field: { equals, not_equals, in, not_in, gt, gte, lt, lte, like, exists } }` ใช้ร่วมกับ `and` / `or` ได้ ค่าเป็น `'$me'`, `'$now'`, `'$today'`, `'$startOfWeek'` หรือ `'$startOfMonth'` ได้ ([ฉัน ตอนนี้ และวันนี้](/th/guide/local-api#where-values)) |
| `sort` | `find` | path ของ field ใส่ `-` เพื่อเรียงจากมากไปน้อย ค่าเริ่มต้น `-createdAt` |
| `limit` | `find` | ค่าเริ่มต้น 10 และ `0` คืนทุกรายการที่ตรง |
| `page` | `find` | เริ่มที่ 1 ค่าเริ่มต้น 1 |

`find` คืน `{ docs, totalDocs, limit, page, totalPages, hasNextPage, hasPrevPage }`

<!-- api: EasyCMS -->
## Method {#methods}

### เอกสาร {#documents}

| Method | คืนค่า | |
|---|---|---|
| `find(collection, options?)` | หน้าหนึ่งของเอกสาร | รายการพร้อม `where`, `sort`, `limit`, `page` ส่ง `count: false` เพื่อข้ามการนับ (ได้ `null`) และ `cursor` เพื่อแบ่งหน้าด้วย cursor (`nextCursor`) |
| `findById(collection, id, options?)` | เอกสาร \| `null` | เอกสารเดียว |
| `count(collection, options?)` | `number` | จำนวนที่ตรง `where` |
| `aggregate(collection, { sum \| avg, where?, … })` | `number \| null` | ผลรวมหรือค่าเฉลี่ยของ field ตัวเลขระดับบนของเอกสารที่ตรง `where` คำนวณในฐานข้อมูล คืน `null` เมื่อไม่มีค่า |
| `create(collection, data, options?)` | เอกสาร | ตรวจข้อมูล รัน hook และบันทึก |
| `update(collection, id, data, options?)` | เอกสาร | แก้ field ที่ส่งมา ถ้ามี `where` จะบันทึกก็ต่อเมื่อเอกสารที่เก็บไว้ยังตรงเงื่อนไข (compare and set) ไม่ตรงคืน `null` เมื่อเรียกพร้อมกันสองครั้ง จะมีครั้งเดียวที่สำเร็จ |
| `increment(collection, id, field, by, { min?, max? })` | `number \| null` | บวก `by` เข้ากับ field ตัวเลขชั้นบนสุดในคำสั่งเดียว ปลอดภัยเมื่อเรียกพร้อมกัน เช่น สต็อก คืน `null` ถ้าผลจะเกิน `min` / `max` และ throw `NotFoundError` ถ้าไม่มีเอกสาร ไม่รัน hook และไม่ตรวจสิทธิ์ |
| `delete(collection, id, options?)` | เอกสารที่ถูกลบ | ลบเวอร์ชันและงานตั้งเวลาของมันด้วย ถ้าลบผู้ใช้เมื่อเปิด `auth.rbac`: `{ transferTo: id }` โอนเอกสารที่ผู้ใช้เป็นเจ้าของให้ผู้ใช้อีกคน ถ้าไม่ระบุ เอกสารจะไม่มีเจ้าของ |

### Transaction และ SQL {#transactions-and-sql}

| Method | คืนค่า | |
|---|---|---|
| `transaction(async (tx) => …)` | สิ่งที่ฟังก์ชันคืน | รันฟังก์ชันใน transaction เดียวของฐานข้อมูล การอ่านเขียนทุกอย่างข้างในเข้าร่วม ไม่ว่าจะผ่าน `tx` หรือโค้ดอื่นที่มันเรียก commit เมื่อฟังก์ชันจบ rollback และ throw ต่อเมื่อฟังก์ชัน throw hook `before*` รันข้างใน ส่วน hook `after*`, webhook, listener ของ `on`, event ของ `emit()` และ event realtime รอจน commit และถูกทิ้งเมื่อ rollback ถ้าอยู่ใน transaction อยู่แล้วจะเข้าร่วมอันเดิม ไฟล์ที่อัปโหลดไม่ถูก rollback [Transaction](/guide/local-api#transactions) |
| `sql` (tagged template: `` sql`select … ${value}` ``) | แถว | SQL ดิบ ทุก `${}` เป็น parameter ที่ bind ไว้ อยู่ใน transaction เมื่อเรียกจากข้างใน ไม่ผ่านกฎสิทธิ์ hook การตรวจข้อมูล เวอร์ชัน และ event [SQL ดิบ](/guide/local-api#raw-sql) |

### Media {#media}

| Method | คืนค่า | |
|---|---|---|
| `upload({ data, name }, fields?, options?)` | เอกสาร media | เก็บไฟล์ รูปจะได้ขนาดและรูปย่อ |
| `uploadFromURL(url, fields?, options?)` | เอกสาร media | ดาวน์โหลดไฟล์จากลิงก์ แล้วทำแบบ `upload` [จากลิงก์](/th/guide/uploads#from-a-link) |
| `mediaURL(key)` | `string` | URL ของไฟล์ที่เก็บไว้: URL สาธารณะ หรือ URL ของ API สำหรับไฟล์ส่วนตัว |
| `signedMediaURL(doc, { expiresIn?, size? })` | `string` | ลิงก์ไปไฟล์ส่วนตัวที่เปิดได้โดยไม่ต้องล็อกอินจนกว่าจะหมดอายุ (ค่าเริ่มต้น `'1h'` สูงสุด `'7d'`) [โฟลเดอร์ส่วนตัว](/th/guide/uploads#private-folders) |
| `verifyMediaSignature(key, expires, signature)` | `boolean` | ลิงก์ที่เซ็นนั้นของจริงและยังไม่หมดอายุไหม |
| `storageFor(isPrivate)` | `StorageAdapter` | storage ของไฟล์สาธารณะหรือไฟล์ส่วนตัว (`upload.privateStorage`) |
| `createUpload({ name, size, type? }, fields?, options?)` | `{ ticket, upload }` | เริ่มอัปโหลดตรงไปที่ storage [ไฟล์ใหญ่](/th/guide/uploads#large-files) |
| `completeUpload(ticket, options?)` | เอกสาร media | ตรวจไฟล์ที่ส่งตรงไปที่ storage แล้วสร้างเอกสาร |
| `mediaUsage(ids)` | `number` | จำนวนเอกสารที่ใช้ไฟล์เหล่านี้ใน upload field ชั้นบนสุด |

### ฉบับร่างและเวอร์ชัน {#drafts-and-versions}

| Method | คืนค่า | |
|---|---|---|
| `unpublish(collection, id, options?)` | เอกสาร | เอาเอกสารออกจากเว็บ |
| `discardDraft(collection, id, options?)` | เอกสาร | ทิ้งฉบับร่างที่ค้างของเอกสารที่เผยแพร่แล้ว |
| `findVersions(collection, id, options?)` | หน้าหนึ่งของเวอร์ชัน | ใหม่สุดก่อน ต้องมีสิทธิ์แก้ |
| `findVersion(collection, id, versionId, options?)` | เวอร์ชัน \| `null` | เวอร์ชันเดียวพร้อม `data` |
| `restoreVersion(collection, id, versionId, options?)` | เอกสาร | ใช้เวอร์ชันเก่าเป็นปัจจุบัน (เป็นฉบับร่างถ้ามี drafts) |

### Global {#globals}

| Method | คืนค่า | |
|---|---|---|
| `findGlobal(slug, options?)` | global | อ่าน global |
| `updateGlobal(slug, data, options?)` | global | แก้ global |
| `unpublishGlobal(slug, options?)` | global | เอาออกจากเว็บ |
| `discardGlobalDraft(slug, options?)` | global | ทิ้งฉบับร่างที่ค้าง |
| `findGlobalVersions(slug, options?)` | หน้าหนึ่งของเวอร์ชัน | ใหม่สุดก่อน |
| `findGlobalVersion(slug, versionId, options?)` | เวอร์ชัน \| `null` | เวอร์ชันเดียว |
| `restoreGlobalVersion(slug, versionId, options?)` | global | ใช้เวอร์ชันเก่าเป็นปัจจุบัน |

### ตัวอย่างสด {#live-preview}

| Method | คืนค่า | |
|---|---|---|
| `preview(collection, id \| null, data, options?)` | `{ doc, url }` | เอกสารเสมือนบันทึก `data` แล้ว โดยไม่เขียนอะไรลงฐานข้อมูล |
| `previewGlobal(slug, data, options?)` | `{ doc, url }` | แบบเดียวกันสำหรับ global |
| `compute(collection, id \| null, data, options?)` | เอกสาร | คำนวณ[computed fields](/th/guide/computed-fields)ของ `data` ที่ยังไม่บันทึก ไม่เขียนอะไร |
| `computeGlobal(slug, data, options?)` | global | แบบเดียวกันสำหรับ global |
| `recompute(collection, { after?, batch?, onBatch? })` | `{ scanned, updated, last }` | คำนวณ stored computed fields ของทุกเอกสารใหม่ แล้วเขียนเฉพาะที่เปลี่ยน ไม่รัน hook และไม่แตะ `updatedAt` |
| `createPreviewToken(target, { expiresIn? })` | `string` | token ที่เปิดฉบับร่างหนึ่งรายการได้โดยไม่ต้อง login (ค่าเริ่มต้น 1 ชั่วโมง) |
| `verifyPreviewToken(token)` | เป้าหมาย \| `null` | token เปิดอะไร หรือ `null` ถ้าไม่ถูกต้องหรือหมดอายุ |

### State machines {#state-machines}

| Method | คืนค่า | |
|---|---|---|
| `transition(collection, id, name, { input?, user?, overrideAccess? })` | เอกสาร | ย้ายไปอีกสถานะ: ตรวจสถานะต้นทาง, `access`, `requires` และ `guard` เขียนแบบ compare and set (ฝั่งที่แพ้ได้ 409) และบันทึกประวัติ ส่วน `effect` รันหลัง commit [State machines](/th/guide/state-machines) |
| `transitionHistory(collection, id, options?)` | `StateTransitionRecord[]` | transition ของเอกสาร ใหม่สุดก่อน ต้องมีสิทธิ์อ่าน |
| `lockedFields(collection, id)` | `true \| string[]` | field ที่สถานะปัจจุบันล็อกไว้ |

### การตั้งเวลา {#scheduling}

| Method | คืนค่า | |
|---|---|---|
| `schedule(collection, id, { action, at }, options?)` | งาน | เผยแพร่หรือยกเลิกเมื่อถึง `at` |
| `findSchedule(collection, id, options?)` | รายการงาน | งานที่รออยู่ของเอกสาร เรียงตามเวลาที่ใกล้สุด `missing` ของงาน `publish` คือ field ที่ต้องกรอกแต่ยังว่าง ([การตั้งเวลา](/th/guide/drafts#scheduled-publishing)) |
| `cancelSchedule(collection, id, jobId, options?)` | — | ยกเลิกงานที่รออยู่ |
| `scheduleGlobal(slug, { action, at }, options?)` | งาน | แบบเดียวกันสำหรับ global |
| `findGlobalSchedule(slug, options?)` | รายการงาน | |
| `cancelGlobalSchedule(slug, jobId, options?)` | — | |
| `upcomingSchedules({ limit?, from?, to?, user?, overrideAccess? })` | รายการงาน | งานถัดไปจากทุก collection และ global, `from`/`to` (ISO) เอาเฉพาะที่ถึงเวลาในช่วงนั้น |

### งานและ webhook {#jobs-and-webhooks}

| Method | คืนค่า | |
|---|---|---|
| `runJobs(now?)` | `{ scheduled, webhooks, emails, jobs, outbox, tasks, effects, bulk }` | งานตั้งเวลาที่ถึงกำหนด webhook และอีเมลที่ต้องส่งซ้ำ `jobs` ของ config รายการ outbox, task และ effect ของ transition ที่ถึงเวลา (สิ่งที่ cron และตัวจับเวลาเรียก) |
| `jobs.enqueue(name, payload?, { delay?, runAt?, idempotencyKey? })` | id ของ task | เพิ่ม [task](/th/guide/jobs#tasks) ที่รันครั้งเดียว ถ้าอยู่ใน `cms.transaction` จะเพิ่มเมื่อ commit |
| `jobs.get(id)`, `jobs.list({ name?, status?, limit? })` | `TaskRecord`, `TaskRecord[]` | task พร้อมสถานะ จำนวนครั้งที่ลอง และ error |
| `jobs.cancel(id)`, `jobs.retry(id)` | `boolean` | ยกเลิก task ที่รอหรือไม่สำเร็จ หรือใส่ task ที่ไม่สำเร็จหรือยกเลิกกลับเข้าคิว |
| `jobs.idle()` | — | รอ task ที่ process นี้เริ่มไว้ เรียกก่อน serverless function จะ return |
| `workflows.start(name, input?, { id? })` | การรัน | เริ่มการรัน [workflow](/th/guide/workflows) หรือคืนการรันที่มี id นั้น |
| `workflows.sendEvent(event, payload?)` | `number` | ส่ง event ให้การรันที่รออยู่ คืนจำนวนที่ถูกปลุก |
| `workflows.get(id)`, `workflows.list({ name?, status?, limit? })` | การรันพร้อม step, การรัน | การรันพร้อมสถานะ และ step ของการรัน |
| `workflows.cancel(id)`, `workflows.retry(id)` | `boolean` | หยุดการรันที่ยังไม่จบ หรือรันการรันที่ไม่สำเร็จ (หรือต้องดูแล) ต่อจากจุดที่หยุด |
| `on(event, handler)` | `() => void` (เลิกฟัง) | รัน `handler({ event, data, about? })` หลังเกิด event บนเซิร์ฟเวอร์นี้ ทั้งการเปลี่ยนเนื้อหา event จาก `cms.emit()` และ event ข้อผิดพลาดของ Easy CMS ข้อผิดพลาดจะถูกบันทึกใน log [Webhooks](/th/guide/webhooks#listening-on-the-server) |
| `emit(event, data, about?)` | — | ส่ง event ใน `events` ของ config (เช่น `order.paid`) ไปยัง webhook ที่ระบุไว้ `about` คือ `{ collection, id }` [Webhooks](/th/guide/webhooks#your-own-events) |
| `runScheduled(now?)` | `{ ran, failed }` | เฉพาะงานตั้งเวลาที่ถึงกำหนด |
| `retryScheduled(id)` | `boolean` | ใส่งานตั้งเวลาที่ล้มกลับเข้าคิวแล้วรันงานที่ถึงกำหนด คืน `false` ถ้าไม่ใช่งานที่ล้ม |
| `retryWebhooks(now?)` | `{ sent, failed }` | เฉพาะ webhook ที่ถึงเวลาส่งซ้ำ |
| `startScheduler(interval?)` | — | รัน `runJobs` ทุก `interval` ms (ค่าเริ่มต้น 1 นาที) `createEasyCMS` เริ่มให้เองเมื่อมีการตั้งเวลาหรือมี webhook |
| `flushWebhooks()` | — | รอให้การส่ง webhook ที่กำลังทำอยู่เสร็จ เรียกก่อนฟังก์ชัน serverless จะจบ |
| `flushOutbox()` | — | เมื่อ `outbox: true`: รอให้ outbox รันงานที่การบันทึกทิ้งไว้จนถึงตอนนี้ เรียกก่อนฟังก์ชัน serverless จะจบ งานที่ล้มยังอยู่ในคิวรอ retry |
| `sendEmail(message)` | — | เข้าคิวอีเมลให้ adapter `email` ใน config แล้วส่งเบื้องหลัง [อีเมล](/th/guide/email) |
| `flushEmails()` | — | รอให้อีเมลที่กำลังส่งเสร็จ เรียกก่อนฟังก์ชัน serverless จะจบ |
| `settle()` | — | รองานที่ทำต่อหลังตอบ request (backup, อีเมลและ webhook ที่กำลังส่ง, outbox, tasks) เช่น ก่อนฟังก์ชัน serverless จะจบ API handler ทำให้แล้วผ่าน `waitUntil` ของโฮสต์ |
| `inBackground(promise)` | — | จดงานที่ทำต่อหลังตอบ request ไว้ให้ `settle()` และ `busy` (`true` ระหว่างที่ยังมีงาน) |
| `emailAdapter()` | `EmailAdapter \| undefined` | adapter ที่ใช้ส่งตอนนี้ คือผู้ให้บริการที่ admin เลือก ถ้าไม่ได้เลือกจะใช้ `email` ใน config [ผู้ให้บริการอีเมล](/th/guide/email#providers) |

### ค้นหา {#search}

| Method | คืนค่า | |
|---|---|---|
| `search(query, { collections?, locale?, limit?, page?, depth?, user?, overrideAccess? })` | `{ hits: { collection, doc }[], total, page, limit, hasNextPage }` | เอกสารที่ publish แล้วของ collection ที่มี `search` เรียงจากตรงที่สุด อ่านตามตัวเลือกสิทธิ์ที่ส่งมา `total` นับก่อนกรองสิทธิ์ [ค้นหา](/th/guide/search) |
| `subscribe(collection, { where?, id?, draft?, depth?, locale?, after?, user?, overrideAccess? })` | async iterator ของ `{ event, eventId, collection, id, doc? }` มี `ready` และ `close()` | การเปลี่ยนแปลงของ collection ที่มี `realtime: true` ที่บันทึกจาก instance ไหนก็ได้: `create`, `update`, `publish`, `unpublish` พร้อมเอกสารตามสิทธิ์ที่ส่งมา; `delete` และ `leave` มีแค่ id [Realtime](/th/guide/realtime#local-api) |
| `reindexSearch(collection?)` | `{ collection, documents }[]` | สร้าง index ค้นหาใหม่จากฐานข้อมูล ทุก collection ที่ค้นได้หรือเฉพาะหนึ่ง collection |

### อื่นๆ {#other}

| Method | คืนค่า | |
|---|---|---|
| `createApiKey({ name, permissions?, expiresAt?, user? }, options?)` | `{ key, doc }` | [API key](/th/guide/api-keys) ใหม่ (เมื่อมี `apiKeys: true`) key จะถูกคืนมาที่นี่ครั้งเดียว |
| `documentPermissions(collection, id, user)` | `{ update, delete }` | ผู้ใช้ทำอะไรกับเอกสารนี้ได้บ้าง |
| `runAction(collection, name, { id } \| { ids } \| { where }, { user, input? })` | `{ message?, open? }` หรือผลแบบ bulk | รัน [action](/th/guide/actions) ของ collection ในนามของ `user` โดยตรวจสิทธิ์ `when` และฟอร์ม: กับเอกสารเดียว สูงสุด 100 รายการทันที หรือทุกรายการที่ตรงเงื่อนไขเบื้องหลัง |
| `runListAction(collection, name, { user, where?, input? })` | `{ message?, open? }` | รัน [list action](/th/guide/actions#list-actions) ของ collection ครั้งเดียวในนามของ `user` พร้อมตัวกรองของรายการ (ค่าเริ่มต้น `{}`) โดยตรวจสิทธิ์ `when` และฟอร์ม |
| `destroy()` | — | หยุดตัวจับเวลา รอการส่ง webhook และปิดการเชื่อมต่อฐานข้อมูล |
| `uniqueScope(collection, field, { user?, context? })` | `{ [field]: value }` | field ที่ unique ห้ามซ้ำภายในอะไรสำหรับการเรียกนี้ (`uniqueWithin` เช่น tenant) ตามที่ hook จะตั้งให้ คืน `{}` ถ้า unique ทั้งระบบ ใช้หาเอกสารด้วย field นั้น |
| `forRequest(request \| headers)` | `{ user, context }` | ผู้ใช้ (cookie session หรือ Bearer token) และ context (`onRequest`) ของ request แบบเดียวกับ REST ส่งทั้งคู่พร้อม `overrideAccess: false` |

object `cms` ยังมี `config` (config ที่ resolve แล้ว), `auth` (การ login และตรวจ session),
`auth.sso` (การเข้าสู่ระบบด้วย `auth.providers`), `audit` (เมื่อเปิด `audit`: `audit.record({ action, target, doc })` เขียนรายการ), `roles` (เมื่อเปิด `auth.rbac`: `roles.allows(user, { collection }, operation)` บอกว่า role ของผู้ใช้อนุญาตอะไร),
`integrations` (การเชื่อมต่อ: `integrations.get(id)` [การเชื่อมต่อ](/th/guide/integrations)), `emailProviders` (เมื่อมีผู้ให้บริการอีเมล: `emailProviders.suppress(address, reason, detail, source)` ระงับการส่งอีเมลถึงที่อยู่ [ผู้ให้บริการอีเมล](/th/guide/email#providers)), `signIn` (ผู้ให้บริการเข้าสู่ระบบ: `signIn.providers()` คือรายการที่ใช้เข้าสู่ระบบได้ตอนนี้ ทั้งจาก config และที่เปิดในหน้า admin ส่วน `signIn.reset(null)` กลับไปใช้ของ config [ตั้งในหน้า admin](/th/guide/sso#in-the-admin)), `ai` (เมื่อมี
`@easy-cms/plugin-ai` ไม่อย่างนั้นเป็น `null`: `ai.generate({ feature, prompt })` [AI](/th/guide/ai)),
`db`, `storage`, `logger` และ `cwd`

`db` คือ database adapter ที่อยู่ใต้กฎสิทธิ์ hook และ version สิ่งที่มันมีให้อาจเปลี่ยนได้ระหว่าง minor version ส่วน `config` คือ config
ที่ resolve แล้ว: option ที่คุณตั้งคงที่ ส่วนที่เหลือ (ค่าเริ่มต้นที่เติมให้) อาจเพิ่มขึ้น `@easy-cms/core/internal` และ `@easy-cms/drizzle`
เป็นของที่แพ็กเกจ `@easy-cms/*` ใช้ร่วมกัน ไม่ใช่ public API

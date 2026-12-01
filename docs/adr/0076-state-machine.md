# ADR-0076: State machine ระดับ collection

- **สถานะ:** Accepted
- **วันที่:** 2026-11-30
- **เกี่ยวข้อง:** [ADR-0069](0069-typescript-backend-six-levels.md) (ระดับ 4 Business engine), [ADR-0065](0065-code-first-application-engine.md) (actions, Kanban),
  [ADR-0053](0053-outbox-for-after-hooks.md) (outbox), [ADR-0072](0072-escape-hatches.md) (transaction), [ADR-0037](0037-own-documents-and-field-permissions.md) (สิทธิ์ของ field),
  [ADR-0075](0075-computed-fields.md), [ADR-0077](0077-task-queue-and-durable-workflows.md), [ADR-0074](0074-studio.md)

## บริบท

- ระบบธุรกิจ (ร้านค้า, เคลมประกัน, อนุมัติเอกสาร) พังเพราะสถานะข้ามขั้น หรือถูกเปลี่ยนโดยคนที่ไม่มีสิทธิ์ในจังหวะนั้น
  วันนี้ dev เขียน `if/else` ยาวใน `beforeChange` เอง (`directions/images/5 - business logic engine`, ตกลงกัน 2026-11-30)
- ที่มีแล้ว:
  - `drafts: true` เพิ่ม `status` (`draft` | `published`) สำหรับวงจรการเผยแพร่ ไม่ใช่สถานะทางธุรกิจ
  - `actions` (`on: document | row | bulk`, `when`, `access`, `fields`, `confirm`, `run`) สร้างปุ่มและ endpoint ให้
  - `update(..., { where })` เป็น compare-and-set: คืน `null` ถ้าเอกสารไม่ตรง `where` แล้ว
  - `cms.transaction()` (ADR-0072) และ outbox (ADR-0053)

## การตัดสินใจ

- **ประกาศใน collection config:**

  ```ts
  stateMachine: {
    field: 'state',
    initial: 'draft',
    states: {
      draft: {},
      pending_approval: { lock: ['amount'] },
      approved: { lock: true },
      paid: { lock: true },
      refunded: { lock: true, final: true },
    },
    transitions: {
      submit: { from: 'draft', to: 'pending_approval', label: 'Submit for approval', requires: ['amount', 'attachments'] },
      approve: {
        from: 'pending_approval', to: 'approved',
        access: ({ user }) => user?.role === 'manager',
        guard: ({ doc }) => doc.amount < 50000 || 'Over 50,000 needs CFO approval',
      },
      refund: {
        from: ['paid'], to: 'refunded',
        fields: [{ name: 'reason', type: 'text', required: true }],
        effect: async ({ doc, input, cms }) => { /* … */ },
      },
    },
  }
  ```

  - `field` เป็น field ที่ระบบเพิ่มให้ (select ของชื่อ state) มี index และแยกจาก `status` ของ drafts
    เอกสารที่ `approved` แล้วยังมีฉบับร่างที่แก้ค้างอยู่ได้ (ทั้งสองเรื่องตั้งฉากกัน)
  - หนึ่ง state machine ต่อ collection
- **`access` กับ `guard` แยกกัน:**
  - `access({ user, doc })` = ใครกดได้ ถ้า `false` ปุ่มจะไม่แสดง
  - `guard({ doc, user, input })` = ข้อมูลพร้อมหรือยัง คืน `true` หรือ string (เหตุผล) ถ้าไม่ผ่าน ปุ่มจะแสดงแบบ disabled พร้อมเหตุผล
  - `requires: [...]` = field ที่ต้องมีค่า เป็นทางลัดของ guard ที่บอกชื่อ field ที่ขาดให้เอง
- **เปลี่ยนสถานะได้ทางเดียว:** `cms.transition(collection, id, name, { input, user })`
  - ใน transaction: อ่านเอกสาร → ตรวจ `access`, `requires`, `guard` → รัน `before` → update ด้วย `where: { [field]: { equals: from } }` (CAS)
  - ถ้า CAS ได้ `null` (มีคนเปลี่ยนไปก่อน) ตอบ 409 โดยไม่บันทึกอะไร จึงกันการกดพร้อมกันสองคนได้โดยไม่ต้อง lock
  - `create` ได้ `initial` เสมอ ส่วน `create` หรือ `update` ที่ส่ง field state มาตรงๆ จะถูกปฏิเสธ (400) ยกเว้น `overrideAccess: true`
  - `cms.sql` ยังข้ามได้ตามหลักการของ ADR-0072 (ทางที่ข้ามต้องเห็นในโค้ด) ไม่ทำ trigger หรือ CHECK constraint ต่อ adapter
- **สองจังหวะ:**
  - `before({ doc, user, input, cms })` รันใน transaction คืนข้อมูลที่จะบันทึกพร้อมสถานะใหม่ได้ และ throw เพื่อยกเลิก
  - `effect({ doc, user, input, previousState, state, cms })` รันหลัง commit แบบ at-least-once **เสมอ** ไม่ขึ้นกับ `outbox`:
    แถวประวัติใน `state-transitions` ที่เขียนใน transaction เดียวกันเก็บสถานะของ effect (`pending` → `running` → `done`/`failed`)
    รันทันทีหลัง commit ถ้าล้มเหลว `runJobs` ลองใหม่หลัง 1m, 5m, 30m, 2h, 12h แล้วจึง `failed` (claim ด้วย CAS และ lease 5 นาที)
    (ตอนทำจริงเปลี่ยนจากแผนเดิมที่ผูกกับ outbox: เก็บไว้ในแถวประวัติแทน จึงไม่ต้องเพิ่มคอลัมน์ให้ตาราง outbox และไม่หายแม้ไม่เปิด outbox)
    งานยาวหรือหลายขั้นให้เรียก `cms.workflows.start()` (ADR-0077)
- **`lock` ต่อ state:**
  - `lock: true` = แก้ field ใดไม่ได้เลยนอกจากผ่าน transition ส่วน `lock: ['amount']` = ล็อกเฉพาะ field ที่ระบุ
  - บังคับที่ server (400) และหน้า admin แสดงเป็น readOnly; `overrideAccess` ข้ามได้
  - `final: true` = ไม่มี transition ออก (ตรวจตอน boot ว่า transitions ไม่มี `from` ที่เป็น final)
- **transition คือ action:**
  - แต่ละ transition สร้าง `CollectionAction` (`on: ['document', 'bulk']`) ให้อัตโนมัติ
    `from` → `when`, `access` → `access`, `guard`/`requires` → `disabled` (option ใหม่ของ action ทุกตัว: ปุ่มแสดงเป็นสีจางพร้อมเหตุผล
    และการกดผ่านทางอื่นถูกปฏิเสธด้วยเหตุผลเดียวกัน), `fields` → ฟอร์ม, `confirm` ใช้ได้ตามเดิม, `default: 'editors'`
  - ชื่อ transition จึงต้องเป็นชื่อ action ที่ถูกต้อง (ตัวพิมพ์เล็ก ตัวเลข และ `-`) และห้ามซ้ำกับ action ของ collection
  - ได้ทันที: ปุ่มบนหน้า Edit, bulk ในรายการ, REST `POST <api>/<collection>/<id>/transitions/<name>`, GraphQL mutation
    และ MCP tool (agent เรียกได้เฉพาะ transition ที่ `access` ผ่าน)
  - type ของชื่อ transition infer มาจาก config: `cms.transition('orders', id, 'aprove')` compile ไม่ผ่าน
- **ประวัติ:** builtin collection `state-transitions` (`collection`, `docId`, `transition`, `from`, `to`, `user`, `userName`, `input`, สถานะของ effect)
  - อ่านผ่าน `cms.transitionHistory()` และ `GET <api>/<collection>/<id>/transitions` เท่านั้น ใช้สิทธิ์ `read` ของเอกสารต้นทาง
    แสดงเป็น timeline ใน sidebar ของหน้า Edit
  - ลบเอกสารแล้วประวัติยังอยู่ (audit) จนกว่าจะลบเอง
- **แสดงผล:**
  - รายการ: field state ใช้เป็น column, ตัวกรอง และ `badge` ได้เหมือน select
  - mini diagram ของ states ใน sidebar ของหน้า Edit: สถานะปัจจุบัน transition ที่ผู้ใช้ทำได้ตอนนี้ และที่ยังทำไม่ได้พร้อมเหตุผล
    วาดจาก `stateGraph` ใน admin schema ด้วย `layoutStateGraph` ของ `@easy-cms/core/state-diagram` แบบบนลงล่าง
    ชุดเดียวกับ diagram เต็มของ Studio (#515) ที่วาดซ้ายไปขวา
  - field ที่ล็อกมาจาก `locked` ใน `admin/ui/access/<collection>/<id>` และหน้า admin โหลดสิทธิ์ใหม่หลังบันทึก (guard อาจผ่านแล้ว)
- **drafts:** สถานะเป็นของเอกสารที่ live ฉบับร่างไม่เก็บ (อ่านฉบับร่างได้สถานะของ live และการบันทึกฉบับร่างคงสถานะเดิม)
  - Kanban ของ ADR-0065 ใช้ state machine ได้: คอลัมน์ = states และการลากการ์ด = `cms.transition()`
    (ไม่มี transition ก็วางไม่ได้) แยกเป็นงานของ Kanban

## ยังไม่ทำ

- หลาย state machine ต่อ collection, state ซ้อน (hierarchical) และ parallel states
- transition อัตโนมัติตามเวลา (เช่น หมดอายุหลัง 7 วัน) ทำด้วย workflow + `step.sleep` (ADR-0077)
- แก้ states หรือ transitions จากหน้า admin หรือ Studio: เป็น code-first (ADR-0004)

## ผลที่ตามมา

- ✅ ไม่ต้องเขียน `if/else` ใน `beforeChange` ปุ่มที่ถูกต้องตามสิทธิ์และสถานะขึ้นเอง และกดพร้อมกันก็ไม่เพี้ยน
- ✅ ทุกทางเข้า (admin, REST, GraphQL, MCP, Local API) ผ่านกฎชุดเดียวกัน
- ⚠️ เพิ่ม `stateMachine` ให้ collection ที่มีข้อมูลแล้วต้อง migrate ค่าเริ่มต้นของ field state (`migrate:create` ใส่ `initial` ให้แถวเดิม)
- ⚠️ เปลี่ยนชื่อหรือลบ state ที่มีเอกสารอยู่: boot จะเตือนและต้องเขียน data migration เอง
- ⚠️ `effect` รันแบบ at-least-once: ถ้า process ตายหลังเรียกบริการภายนอกแต่ก่อนบันทึกว่า `done` จะรันซ้ำ เอกสารต้องสอนให้ทำ idempotent

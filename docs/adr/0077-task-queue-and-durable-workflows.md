# ADR-0077: Task queue และ durable workflows

- **สถานะ:** Accepted
- **วันที่:** 2026-11-30
- **เกี่ยวข้อง:** [ADR-0069](0069-typescript-backend-six-levels.md) (ระดับ 5 Durable workflows), [ADR-0052](0052-postgres-job-queue.md) (คิวงานในฐานข้อมูล),
  [ADR-0053](0053-outbox-for-after-hooks.md) (outbox), [ADR-0072](0072-escape-hatches.md) (transaction, ยังไม่ทำ Redis/BullMQ),
  [ADR-0067](0067-multi-runtime.md) (หลาย runtime), [ADR-0076](0076-state-machine.md)

## บริบท

- logic ที่มีหลายขั้นและใช้เวลานาน เช่น ตัดบัตร → รอ webhook ยืนยัน → ตัดสต็อกและส่งอีเมล → ถ้าผ่านไป 24 ชม. ยังไม่จ่ายให้ยกเลิกและคืนสต็อก
  ถ้าเขียนแยกเป็นหลาย job จะไล่โค้ดยาก (`directions/images/5 - business logic engine`, ตกลงกัน 2026-11-30)
- ที่มีแล้ว:
  - `jobs` (`JobConfig { name, every?, at?, run }`) เป็นงานตามเวลาวนซ้ำเท่านั้น: enqueue งานครั้งเดียวพร้อม payload ไม่ได้, ไม่มี retry, ไม่มีคิว
  - runner: scheduler ใน process (ทุก 60 วินาที), `GET <api>/jobs/run` ด้วย `cronSecret` และ `easy-cms jobs:run`
  - outbox (ADR-0053): ตาราง `outbox`, lease 5 นาที, claim ด้วย compare-and-set, backoff 1m/5m/30m/2h/12h แล้ว `failed`,
    หน้า Settings → Jobs พร้อม retry
- ADR-0069 วาง "workflow หลายขั้นที่ใช้เวลานาน" เป็นงานถัดไปของระดับ 5 และ ADR-0052/0072 ยืนยันว่าไม่เพิ่ม infra (ไม่มี Redis, ไม่ใช้ Temporal)

## การตัดสินใจ

### ชั้นที่ 1: task queue (งานครั้งเดียว)

- **ประกาศ task ใน config แล้ว enqueue จากที่ใดก็ได้:**

  ```ts
  tasks: [
    defineTask({ name: 'send-receipt', retries: 5, concurrency: 10,
      run: async ({ payload, cms, attempt }) => { … } }),
  ]
  await cms.jobs.enqueue('send-receipt', { orderId }, { delay: '10m', idempotencyKey: `receipt-${orderId}` })
  ```

  - ตาราง `task-queue` ใน DB เดียวกับข้อมูล (ไม่ใช้ชื่อ `tasks` เพราะชนกับ collection ของผู้ใช้ที่ชื่อนี้ได้ง่าย)
    ใช้รูปแบบเดียวกับ outbox: claim ด้วย CAS และ lease ที่หมดอายุแล้วคนอื่นหยิบต่อได้
  - enqueue ใน `cms.transaction()` จะเห็นงานเมื่อ commit เท่านั้น ถ้า rollback ก็ไม่มีงาน
  - `idempotencyKey`: enqueue ซ้ำด้วย key เดิมระหว่างที่งานยังไม่หมดอายุ (ดู retention) ได้งานเดิมคืน
- **ค่าเริ่มต้น (ตั้งค่าเองต่อ task ได้):**
  - retry 5 ครั้ง ด้วย backoff ชุดเดียวกับ outbox (1m, 5m, 30m, 2h, 12h) แล้วเป็น `failed` และ throw `NonRetryableError` เพื่อหยุดทันทีได้
  - `concurrency` ต่อชื่อ task (ค่าเริ่มต้นไม่จำกัด) รอบแรกยังไม่มี priority
  - payload เป็น JSON ไม่เกิน 256 KB ถ้าใหญ่กว่านั้นให้เก็บเป็นไฟล์แล้วส่ง id
  - งานที่จบแล้วลบหลัง 30 วัน (`taskRetentionDays` ระดับบนของ config เพราะ `jobs` เป็น list ของงานตามรอบอยู่แล้ว)
  - type ของ payload มาจาก argument ของ `run`: `run: ({ payload }: TaskArgs<{ orderId: number }>) => …`
    แล้ว `cms.jobs.enqueue` ตรวจชื่อและ payload ตอน compile (ระบุ generic ของ `defineTask` ตรงๆ ทำให้ชื่อกลายเป็น string)
  - ทำไปแล้วใน #513: `cms.jobs.get/list/cancel/retry/idle` และแท็บ Tasks ใน Settings → Jobs (retry, cancel)
- `jobs` แบบวนซ้ำที่มีอยู่ยังใช้ได้ตามเดิม

### ชั้นที่ 2: durable workflow (สร้างบน task queue)

- **workflow คือฟังก์ชันที่ replay ได้:**

  ```ts
  export const orderCheckout = defineWorkflow({
    name: 'order-checkout',
    version: 1,
    run: async ({ input, step }) => {
      const charge = await step.run('charge', () => stripe.charge(input.orderId))
      const paid = await step.waitForEvent('payment.confirmed', { match: { chargeId: charge.id }, timeout: '24h' })
      if (!paid) {
        await step.run('cancel', () => cancelOrderAndRestock(input.orderId))
        return { status: 'cancelled' }
      }
      await step.run('stock', () => cutStock(input.orderId))
      await step.run('email', () => sendReceipt(input.orderId))
      return { status: 'done' }
    },
  })
  await cms.workflows.start('order-checkout', { orderId }, { id: `order-${orderId}` })
  await cms.workflows.sendEvent('payment.confirmed', { chargeId })
  ```

  - `step.run(name, fn)`: ผลลัพธ์ (JSON, ไม่เกิน 256 KB) ถูกบันทึกลง `workflow-steps` เมื่อ replay จะใช้ผลเดิมโดยไม่รันซ้ำ
    ถ้า fn throw จะ retry ตามค่าของ task แต่ละ step จึงรันแบบ at-least-once (fn ที่เรียกภายนอกต้อง idempotent หรือใช้ idempotency key ของ provider)
  - `step.sleep(name, duration)`: พัก run แล้วปลุกเมื่อครบเวลา ไม่กิน process
  - `step.waitForEvent(name, { match, timeout })`: คืน payload ของ event หรือคืน `null` เมื่อหมดเวลา
  - โค้ดนอก `step.*` ต้อง deterministic (ไม่ใช้ `Date.now()` หรือ `Math.random()` ตรงๆ แต่ใช้ `step.now()` และ `step.random()`)
  - `id` ของ run ทำหน้าที่ idempotency key ด้วย: เริ่มซ้ำด้วย id เดิมได้ run เดิมคืนมา
  - compensation (saga) เขียนเป็นโค้ดปกติด้วย `if`/`try-catch` + `step.run` ไม่มี DSL แยก
- **Event:**
  - `sendEvent` เก็บ event ลงตาราง `workflow-events` (TTL ค่าเริ่มต้น 7 วัน) แล้วปลุก run ที่รอ event ที่ match อยู่
  - `waitForEvent` ตรวจ event ที่ match และมาถึงก่อนหน้า (หลังเวลาเริ่ม run) ก่อนเริ่มรอ จึงไม่ทำ event หายเมื่อ webhook มาเร็วกว่า workflow
  - ไม่มี endpoint สาธารณะสำหรับ event: dev เขียน `endpoint` ของตัวเองที่ตรวจ signature ของ provider แล้วเรียก `sendEvent`
    เอกสารมี recipe Stripe และ webhook ทั่วไป
- **Deploy ขณะที่ run ค้าง:**
  - replay แล้วชื่อ step ไม่ตรงกับประวัติ: พัก run ไว้เป็น `needs_attention` ไม่เดาต่อ
    แล้วให้คนเลือกใน admin ว่าจะ retry ด้วยโค้ดใหม่, cancel หรือข้าม step
  - `version` ที่ dev เพิ่มเอง: run เก็บ version ตอนเริ่ม ถ้า config ยังมี `defineWorkflow` ของ version นั้น (export ไว้คู่กัน) จะใช้โค้ดของ version นั้น
  - ไม่ pin จาก hash ของโค้ด เพราะ bundler เปลี่ยน hash ทุก build
- **Runner:**
  - step เสร็จแล้วรัน step ถัดไปต่อทันทีใน process เดิม ไม่ต้องรอ tick
  - scheduler หรือ cron ทำแค่ปลุก run ที่ `sleep` หรือ timeout ครบกำหนด และกู้ run ที่ lease หมดอายุ (process ตาย)
  - serverless (ADR-0067): runner เก็บเวลา และเมื่อใกล้ถึงเวลาจำกัดของ invocation จะหยุดหลังจบ step ปัจจุบันแล้วปล่อยให้รอบถัดไปรันต่อ
- **สถานะของ run:** `running`, `sleeping`, `waiting`, `completed`, `failed`, `cancelled`, `needs_attention`
  - `cms.workflows.get(id)`, `cancel(id)` และ `list({ name, status })`; ข้อมูลเก็บใน `workflow-runs` และ `workflow-steps` ตาม `taskRetentionDays`

### หน้า admin และการทดสอบ

- **Settings → Jobs** (หน้าเดียวกับ outbox): แท็บ Tasks และ Workflows
  - รายการ run → timeline ของ step พร้อม input, output, error และจำนวนครั้งที่ลอง
  - ปุ่ม retry, cancel, ข้าม step (สำหรับ `needs_attention`) และส่ง event ด้วยมือ ใช้สิทธิ์ admin เท่านั้น
- **`createTestCms()`** (`@easy-cms/core/testing`): ใช้ `db-memory` กับนาฬิกาจำลอง
  - `clock.advance('24h')` ทำให้ `sleep` และ timeout ครบกำหนดทันที
  - `runUntilIdle()` รัน task และ step จนไม่เหลืองานที่พร้อมรัน

## ยังไม่ทำ

- priority และ rate limit ต่อ task (ADR-0052 ระบุไว้แล้ว)
- child workflow, การรอหลาย event พร้อมกัน และ `Promise.all` ของ step
- Redis/BullMQ หรือ engine ภายนอก (Temporal, Inngest): ADR-0052 และ ADR-0072 ยังใช้ได้
- ตัวแก้ workflow แบบลากวาง: เป็น code-first (ADR-0004)

## ผลที่ตามมา

- ✅ logic หลายวันหรือข้ามหลายระบบอยู่ในฟังก์ชันเดียวที่อ่านจากบนลงล่าง และไม่ต้องมี infra เพิ่ม
- ✅ task queue แบบครั้งเดียวมีประโยชน์ในตัวเอง (ส่งอีเมล, สร้างไฟล์, เรียก API ภายนอก)
- ⚠️ step เป็นแบบ at-least-once: เอกสารต้องสอนเรื่อง idempotency ให้ชัด
- ⚠️ กติกา deterministic ผิดได้ง่าย: replay ที่ชื่อ step ไม่ตรงจะเป็น `needs_attention` แทนที่จะพังเงียบ และ dev mode เตือนเมื่อเรียก `Date.now()` ใน `run`
- ⚠️ ตาราง `workflow-steps` โตเร็วถ้า run เยอะ ต้องมี retention และ index ตาม `runId`

## สิ่งที่ทำใน #514 และที่ยังไม่ทำ

- **ทำแล้ว:** `defineWorkflow` (+ `version`), `cms.workflows.start/sendEvent/get/list/cancel/retry`, `step.run/sleep/waitForEvent/now/random`,
  ตาราง `workflow-runs`, `workflow-steps`, `workflow-events` การรันเดินหน้าด้วย task ภายใน `easy-cms:workflow` ของ task queue
  (#513) จึงได้ lease, การรับต่อเมื่อ process หยุด และเวลาที่จะรันมาเลย การรันมี lease ของตัวเองด้วย (CAS) จึงไม่เดินซ้อนกัน
- step จับคู่ด้วยลำดับและชื่อ ถ้าไม่ตรง → `needs_attention` และ `retry` ลบ step ตั้งแต่จุดที่เปลี่ยนแล้วรันต่อด้วยโค้ดปัจจุบัน
  (แทน "ข้าม step" ที่วางไว้) ส่วน `retry` ของการรันที่ไม่สำเร็จจะลบ step ที่ล้มแล้วรันต่อ
- step ที่ล้มจนหมดจำนวนลองหรือเป็น `NonRetryableError` จะ throw `StepFailedError` เข้าไปใน workflow ให้ดักเพื่อย้อนกลับเองได้
- แท็บ Workflows ใน Settings → Jobs: 50 การรันล่าสุดพร้อม step, retry และ cancel ส่วน task ภายในของ workflow ไม่แสดงในแท็บ Tasks
- การทดสอบใช้ `cms.runJobs(new Date(...))` เพื่อเลื่อนเวลา และ `cms.jobs.idle()` (TaskArgs มี `now` ของรอบนั้นแล้ว)
- **ยังไม่ทำ (แยกเป็นงานถัดไปได้):** `createTestCms()` พร้อมนาฬิกาจำลอง, การหยุดตามเวลาจำกัดของ serverless invocation,
  การเตือน `Date.now()` ใน dev mode, ปุ่มส่ง event ด้วยมือในหน้า admin และ smoke test บน Cloudflare Workers

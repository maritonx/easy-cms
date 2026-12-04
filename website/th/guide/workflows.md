# Workflows

::: info หน้านี้สอนอะไร
เขียนงานที่ใช้เวลาเป็นนาทีหรือเป็นวัน (ตัดบัตร รอการชำระเงิน ส่งของ หรือยกเลิกถ้าผ่านไปหนึ่งวัน) เป็นฟังก์ชันเดียวที่อ่านจากบนลงล่าง
โดยระบบเก็บแต่ละ step ไว้ในฐานข้อมูล การ restart หรือ deploy จึงไม่ทำให้งานหาย

**ควรอ่านก่อน:** [งานเบื้องหลังและ tasks](./jobs)
:::

**workflow** คือฟังก์ชันที่ Easy CMS บันทึกทุก step ไว้ เมื่อรอ (พัก หรือรอ event) การรันจะหยุดและไม่กิน process
เมื่อรันต่อ Easy CMS จะรันฟังก์ชันใหม่ตั้งแต่ต้น และทุก step ที่ทำไปแล้วจะคืนค่าเดิมโดยไม่รันซ้ำ

```ts
import { defineWorkflow, type WorkflowArgs } from '@easy-cms/core'

export const orderCheckout = defineWorkflow({
  name: 'order-checkout',
  run: async ({ input, step, cms }: WorkflowArgs<{ orderId: number }>) => {
    const charge = await step.run('charge', () => stripe.charge(input.orderId))
    const paid = await step.waitForEvent('payment.confirmed', {
      match: { chargeId: charge.id },
      timeout: '24h',
    })
    if (!paid) {
      await step.run('cancel', () => cancelOrderAndRestock(cms, input.orderId))
      return { status: 'cancelled' }
    }
    await step.run('stock', () => cutStock(cms, input.orderId))
    await step.run('email', () => sendReceipt(cms, input.orderId))
    return { status: 'done' }
  },
})

export default defineConfig({
  // …
  workflows: [orderCheckout],
})
```

เริ่มการรันได้จาก hook, action หรือ `effect` ของ [state machine](./state-machines) และส่ง event จาก endpoint ของคุณเอง
(ที่ตรวจ signature ของผู้ให้บริการแล้ว):

```ts
await cms.workflows.start('order-checkout', { orderId: order.id }, { id: `order-${order.id}` })

// เช่น endpoint รับ webhook ของ Stripe หลังตรวจ signature
await cms.workflows.sendEvent('payment.confirmed', { chargeId: event.data.object.id })
```

`id` คือชื่อของการรัน และทำให้การเริ่มซ้ำไม่สร้างใหม่: id เดิมได้การรันเดิมคืนมา ถ้าไม่ใส่จะได้ id แบบสุ่ม
ถ้าเริ่มใน `cms.transaction` การรันจะเริ่มเมื่อ transaction commit แล้ว

## Step {#steps}

| | |
|---|---|
| `step.run(name, fn, { retries? })` | รัน `fn` ครั้งเดียวและเก็บผลไว้ (JSON ไม่เกิน 256 KB) ถ้า throw จะรันใหม่ภายหลัง (ค่าเริ่มต้นลองใหม่ 5 ครั้ง หลัง 1 นาที, 5 นาที, 30 นาที, 2 ชม., 12 ชม.) ถ้าเป็น `NonRetryableError` หรือครบจำนวนครั้งแล้ว จะ throw `StepFailedError` เข้าไปใน workflow |
| `step.sleep(name, duration)` | พักรอ (`'10m'`, `'2h'`, `'3d'` หรือมิลลิวินาที) |
| `step.waitForEvent(event, { match?, timeout? })` | รอ `sendEvent(event, payload)` ที่ payload มีค่าตาม `match` แล้วคืน payload หรือคืน `null` เมื่อเลย `timeout` event ที่ส่งมาหลังเริ่มรันแต่ก่อนถึง step นี้ก็นับ (event เก็บไว้ 7 วัน) event หนึ่งตัวใช้ได้กับการรอเพียงครั้งเดียวในการรันหนึ่ง: ถ้ารอ event ชื่อเดียวกันอีกครั้ง จะได้ event ตัวอื่น โดยเริ่มจากตัวที่เก่าที่สุด |
| `step.now()`, `step.random()` | เวลาและเลขสุ่มที่เก็บไว้แบบ step |

**ย้อนกลับเอง** ดัก `StepFailedError` แล้วย้อนสิ่งที่ทำไปด้วย step ของมันเอง (saga):

```ts
try {
  await step.run('ship', () => createShipment(order))
} catch (error) {
  if (!(error instanceof StepFailedError)) throw error
  await step.run('refund', () => refund(charge.id))
}
```

error ที่ workflow ไม่ได้ดักไว้จะทำให้การรันไม่สำเร็จ

## กติกาของการรันซ้ำ {#rules}

- **ทำงานจริงใน step** โค้ดนอก `step.*` รันใหม่ทุกครั้งที่ replay จึงควรใช้แค่ตัดสินใจว่าจะทำอะไรต่อ
  ใช้ `step.now()` และ `step.random()` แทน `new Date()` และ `Math.random()`
- **ให้ step รันซ้ำได้อย่างปลอดภัย** ถ้า process หยุดหลัง step ทำงานแล้วแต่ก่อนบันทึกผล step นั้นจะถูกรันอีกครั้ง
  ส่ง idempotency key ของผู้ให้บริการ (เช่นของ Stripe) ถ้ามี
- **step จับคู่ด้วยลำดับและชื่อ** ถ้า deploy เปลี่ยน step ที่การรันที่ค้างอยู่ทำไปแล้ว การรันจะหยุดเป็น **ต้องดูแล** แทนการเดา
  กดลองใหม่เพื่อรันต่อด้วยโค้ดปัจจุบัน (step ตั้งแต่จุดที่เปลี่ยนจะรันใหม่) หรือยกเลิก
- **เวอร์ชัน** ตั้ง `version: 2` เมื่อ step เปลี่ยน และเก็บเวอร์ชันเก่าไว้ใน `workflows` จนกว่าการรันของมันจะจบ
  การรันใช้เวอร์ชันที่เริ่มไว้ ส่วนการรันใหม่ใช้เวอร์ชันสูงสุด

## การรัน {#running}

การรันเดินหน้าในรูป [task](./jobs#tasks): เมื่อเริ่มรัน ส่ง event หรือถึงเวลาลองใหม่ จะรันทันทีใน process เดิม
และ step ถัดไปจะรันต่อทันที ส่วนการพัก timeout และการลองใหม่จะตื่นพร้อมงานเบื้องหลัง (ทุกนาทีบนเซิร์ฟเวอร์ที่รันตลอด หรือ cron ที่เรียก
`<api>/jobs/run`) การรันถูก claim ระหว่างเดินหน้า จึงไม่เดินซ้อนกัน และถ้า process หยุด จะรันต่อหลัง lease 5 นาที

การรันที่จบแล้ว (เสร็จ ไม่สำเร็จ ยกเลิก) และ step ของมันจะถูกลบหลัง `taskRetentionDays` (ค่าเริ่มต้น 30 วัน)

| `cms.workflows` | |
|---|---|
| `start(name, input?, { id? })` | เริ่มการรัน (หรือคืนการรันที่มี id นั้นอยู่แล้ว) |
| `sendEvent(event, payload?)` | ส่ง event แล้วคืนจำนวนการรันที่รออยู่ที่ถูกปลุก (แต่ละการรันตรวจ `match` ของตัวเอง) |
| `get(id)` | การรันพร้อม step: สถานะ ผลของแต่ละ step error และจำนวนครั้งที่ลอง |
| `list({ name?, status?, limit? })` | การรันล่าสุด |
| `cancel(id)` | หยุดการรันที่ยังไม่จบ |
| `retry(id)` | รันการรันที่ไม่สำเร็จหรือต้องดูแลต่อจากจุดที่หยุด |

สถานะ: `pending`, `running`, `sleeping`, `waiting`, `completed`, `failed`, `cancelled` และ `needs_attention`

## ตั้งค่า → งานเบื้องหลัง {#settings-jobs}

แท็บ **Workflows** แสดง 50 การรันล่าสุดพร้อมสิ่งที่รออยู่ และเมื่อเปิดจะเห็นแต่ละ step พร้อมสถานะ จำนวนครั้งที่ลอง และ error
แอดมินของทั้งระบบกด **ลองใหม่** กับการรันที่ไม่สำเร็จ (หรือต้องดูแล) และ **ยกเลิก** การรันที่ยังไม่จบได้

## การทดสอบ {#testing}

เรียก `cms.runJobs(new Date(Date.now() + …))` เพื่อปลุกการพักและ timeout เหมือนเวลานั้นมาถึงแล้ว
และ `await cms.jobs.idle()` เพื่อรอสิ่งที่การเริ่มรันหรือ event สั่งไว้ให้เสร็จ

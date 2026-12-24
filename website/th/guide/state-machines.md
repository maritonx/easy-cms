# State machines

::: info หน้านี้สอนอะไร
กำหนดสถานะให้ collection (draft → pending → approved → paid) และ transition ระหว่างสถานะ: ใครทำได้
ต้องมีอะไรพร้อมก่อน ล็อก field อะไร และรันอะไรหลังจากนั้น ผู้แก้ไขได้ปุ่มหนึ่งปุ่มต่อ transition และไม่มีทางอื่นเปลี่ยนสถานะได้

**ควรอ่านก่อน:** [Actions](./actions), [สิทธิ์การเข้าถึง](./access-control)
:::

งานอนุมัติ เคลม และออเดอร์มักพังเพราะสถานะข้ามขั้น หรือถูกเปลี่ยนในจังหวะที่ไม่ควร `stateMachine` ย้ายกฎเหล่านี้ไปไว้ใน config:

```ts
export default defineConfig({
  // …
  collections: [
    {
      slug: 'expenses',
      fields: [
        { name: 'title', type: 'text' },
        { name: 'amount', type: 'number' },
        { name: 'approvedBy', type: 'text' },
        { name: 'reason', type: 'text' },
      ],
      stateMachine: {
        initial: 'draft',
        states: {
          draft: {},
          pending: { label: 'รออนุมัติ', lock: ['amount'] },
          approved: { lock: true },
          paid: { lock: true },
          refunded: { lock: true, final: true },
        },
        transitions: {
          submit: { from: 'draft', to: 'pending', label: 'ส่งอนุมัติ', requires: ['amount'] },
          'send-back': { from: 'pending', to: 'draft' },
          approve: {
            from: 'pending',
            to: 'approved',
            access: ({ user }) => user?.role === 'admin',
            guard: ({ doc }) => doc.amount < 50000 || 'ยอดเกิน 50,000 ต้องให้ CFO อนุมัติ',
            before: ({ user }) => ({ approvedBy: user?.email }),
          },
          pay: {
            from: 'approved',
            to: 'paid',
            effect: async ({ doc, cms }) => {
              await cms.sendEmail({ to: 'finance@example.com', subject: `จ่าย ${doc.title}` })
            },
          },
          refund: {
            from: 'paid',
            to: 'refunded',
            fields: [{ name: 'why', type: 'text', required: true }],
            confirm: { danger: true },
            before: ({ input }) => ({ reason: input.why }),
          },
        },
      },
    },
  ],
})
```

Easy CMS เพิ่ม field สถานะให้ (`state` หรือชื่อที่ตั้งใน `field`) เป็น select ของสถานะทั้งหมด มี index
และแสดงแบบแก้ไม่ได้ที่แถบข้างของหน้า admin เอกสารใหม่เริ่มที่ `initial`

## สถานะ {#states}

| ตัวเลือก | |
|---|---|
| `label` | ชื่อที่แสดงใน admin ค่าเริ่มต้นคือชื่อสถานะ |
| `lock` | field ที่แก้ไม่ได้ขณะอยู่ในสถานะนี้: `true` คือทุก field หรือระบุชื่อ หน้า admin แสดงแบบแก้ไม่ได้ และเซิร์ฟเวอร์ปฏิเสธด้วย 400 |
| `final` | ไม่มี transition ออกจากสถานะนี้ |

## Transition {#transitions}

| ตัวเลือก | |
|---|---|
| `from`, `to` | สถานะต้นทาง (หนึ่งหรือหลายสถานะ) และสถานะปลายทาง |
| `label` | ชื่อปุ่ม |
| `access({ doc, user })` | ใครทำได้ ถ้า `false` ปุ่มจะไม่แสดง ค่าเริ่มต้นคือผู้ที่แก้เอกสารได้ |
| `guard({ doc, user })` | เอกสารพร้อมหรือยัง: `true` หรือเหตุผลที่ยังไม่พร้อม ปุ่มจะแสดงเป็นสีจางพร้อมเหตุผล |
| `requires` | field ที่ต้องมีค่าก่อน เหตุผลจะบอกชื่อ field ที่ว่าง |
| `fields`, `confirm` | ฟอร์มเล็กๆ ที่ถามก่อนรัน (ค่าอยู่ใน `input`) และการยืนยัน เหมือน [actions](./actions) |
| `before({ doc, user, input })` | รันใน transaction ของ transition: คืนค่าที่จะบันทึกพร้อมสถานะใหม่ หรือ throw เพื่อหยุด |
| `effect({ doc, user, input, previousState, state })` | รันหลัง transition commit แล้ว เช่น ส่งอีเมลหรือเริ่ม [job](./jobs) ลองใหม่หลัง 1 นาที, 5 นาที, 30 นาที, 2 ชม. และ 12 ชม. จนสำเร็จ จึงต้องรันซ้ำได้อย่างปลอดภัย |

config ปฏิเสธตั้งแต่ตอนโหลดถ้าอ้างสถานะหรือ field ที่ไม่มี มี transition ออกจากสถานะ final หรือชื่อ transition
ไม่ใช่ตัวพิมพ์เล็ก ตัวเลข และ `-` (เพราะเป็นชื่อ action ด้วย)

## ทางเดียวที่เปลี่ยนสถานะได้ {#the-only-way}

`cms.transition()`, ปุ่มใน admin, REST, GraphQL และ tool ของ MCP ตรวจแบบเดียวกันตามลำดับ: สถานะของเอกสารเป็นต้นทางของ
transition (ไม่ใช่ได้ 409), `access`, `requires`, `guard` แล้วจึง `before` สถานะใหม่จะถูกเขียนก็ต่อเมื่อสถานะที่บันทึกไว้
ยังเป็นค่าเดิม ถ้าสองคนกด **Approve** พร้อมกัน คนหนึ่งสำเร็จ อีกคนได้ 409 และประวัติถูกเขียนใน transaction เดียวกัน

ผู้ใช้เปลี่ยนสถานะได้เฉพาะเอกสารที่ตัวเองอ่านได้ ไม่ว่า `access` จะตอบอย่างไร และ API key ต้องมีสิทธิ์ **update** ของ collection ด้วย
เอกสารที่ได้กลับมาเป็นแบบที่ผู้ใช้คนนั้นอ่านได้ คือไม่มี field ที่เขาไม่มีสิทธิ์เห็น ส่วนประวัติเปิดให้ทุกคนที่อ่านเอกสารได้
แต่ชื่อคนทำและค่าที่กรอกจะแสดงให้ทีมงานเท่านั้น ไม่แสดงให้ผู้เยี่ยมชมหรือสมาชิกเว็บ

```ts
await cms.transition('expenses', id, 'approve', { user })
await cms.transition('expenses', id, 'refund', { input: { why: 'ชำรุด' } }) // โค้ดฝั่งเซิร์ฟเวอร์
const history = await cms.transitionHistory('expenses', id) // ใหม่สุดก่อน
```

ถ้าไม่ส่ง `user` (หรือส่ง `overrideAccess: true`) ถือเป็นโค้ดฝั่งเซิร์ฟเวอร์ที่เชื่อถือได้: ข้าม `access` แต่ยังตรวจ
`requires` และ `guard` ชื่อ transition มี type จาก config ถ้าพิมพ์ผิดจะ compile ไม่ผ่าน

การเขียน field สถานะตรงๆ หรือแก้ field ที่ถูกล็อก จะถูกปฏิเสธด้วย 400 สำหรับผู้ใช้ (admin, REST, GraphQL)
โค้ดที่เชื่อถือได้ (`overrideAccess`) ทำได้ เช่น ตอน import ส่วน SQL ดิบ (`cms.sql`) อยู่นอกกฎนี้เหมือนที่อื่น

เมื่อใช้ [ฉบับร่าง](./drafts) สถานะเป็นของเอกสารที่ live: ฉบับร่างไม่เก็บสถานะ และการ publish ฉบับร่างไม่เปลี่ยนสถานะ

## ในหน้า admin {#admin}

แต่ละ transition เป็น [action](./actions) บนหน้าแก้ไข (และใช้กับเอกสารที่เลือกในรายการแบบ bulk ได้) แสดงเฉพาะในสถานะต้นทาง
และกับผู้ที่ `access` อนุญาต transition ที่ `guard` หรือ `requires` ยังไม่ผ่านจะแสดงเป็นสีจางพร้อมเหตุผล field ที่ถูกล็อกแก้ไม่ได้
แถบข้างแสดงแผนภาพเล็ก ๆ ของ state machine (สถานะของเอกสาร transition ที่คุณทำได้จากสถานะนั้น
และที่ยังทำไม่ได้เป็นเส้นประพร้อมเหตุผล) และประวัติสถานะ: transition ไหน ใครทำ และเมื่อไหร่

ถ้าตั้ง `admin: { board: { groupBy: 'state' } }` หน้ารายการจะมี[บอร์ด](./admin#board): คอลัมน์ละหนึ่งสถานะ และการลากการ์ดคือการทำ transition ไปคอลัมน์นั้น

ถ้าอยากตรวจ state machine ก่อนรันจริง วาง config ลงใน [Studio](./studio#state-machine) แล้วจะเห็นแผนภาพสถานะและ transition
พร้อมคำเตือนเมื่อมีสถานะที่ไปไม่ถึงหรือออกไม่ได้

## Effect {#effects}

`effect` รันเมื่อ transition commit แล้วเท่านั้น ไม่รันถ้า rollback บันทึกไว้คู่กับ transition และ `runJobs`
(scheduler หรือ cron endpoint) ลองใหม่จนสำเร็จ หลังลองใหม่ห้าครั้งจะถูกบันทึกว่าล้มเหลว งานยาวหรือหลายขั้น (ตัดบัตร, รอ webhook)
ให้เริ่ม job หรือ workflow จาก effect แทน

## REST {#rest}

| | |
|---|---|
| `POST /api/cms/<collection>/<id>/transitions/<name>` `{ input? }` | ทำ transition แล้วคืนเอกสาร |
| `GET /api/cms/<collection>/<id>/transitions` | `{ docs }`: ประวัติ ใหม่สุดก่อน |
| `POST /api/cms/<collection>/<id>/actions/<name>` | transition เดียวกันในรูป action (ที่หน้า admin เรียก) |

GraphQL มี `transition<Type>(id, name, input)` และเซิร์ฟเวอร์ [MCP](./mcp) มี tool `transition_<collection>`
ทั้งสองไม่ให้ `update` ตั้งค่าสถานะ

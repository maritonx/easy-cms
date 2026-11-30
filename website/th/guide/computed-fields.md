# Computed fields

::: info หน้านี้สอนอะไร
field ที่ค่าคำนวณจาก field อื่นในเอกสารเดียวกัน เช่น ยอดต่อรายการ ยอดรวมใบเสนอราคา หรือชื่อเต็ม
เก็บลงฐานข้อมูลเพื่อกรองและเรียงได้ หรือคำนวณตอนอ่าน และผู้แก้ไขเห็นค่าใหม่ทันทีที่พิมพ์

**ควรอ่านก่อน:** [Fields](./fields)
:::

computed field คือ field ปกติที่มี `computed` Easy CMS คำนวณค่าด้วยฟังก์ชันของคุณทุกครั้งที่บันทึก (หรืออ่าน)
ไม่มีใครพิมพ์ค่าเอง และค่าที่ส่งมาทาง admin, REST, GraphQL หรือ Local API จะถูกตัดทิ้ง

```ts
const num = (v: unknown) => (typeof v === 'number' ? v : 0)

export default defineConfig({
  // …
  collections: [
    {
      slug: 'quotes',
      fields: [
        { name: 'title', type: 'text' },
        {
          name: 'items',
          type: 'array',
          fields: [
            { name: 'price', type: 'number' },
            { name: 'qty', type: 'number' },
            {
              name: 'lineTotal',
              type: 'number',
              computed: {
                mode: 'stored',
                deps: ['price', 'qty'],
                compute: ({ siblingData }) => num(siblingData.price) * num(siblingData.qty),
              },
            },
          ],
        },
        { name: 'discount', type: 'number' },
        {
          name: 'total',
          type: 'number',
          index: true,
          computed: {
            mode: 'stored',
            deps: ['items', 'discount'],
            compute: ({ data }) =>
              data.items.reduce((sum, row) => sum + num(row.lineTotal), 0) - num(data.discount),
          },
        },
      ],
    },
  ],
})
```

## ตัวเลือก {#options}

| ตัวเลือก | |
|---|---|
| `mode` | `'stored'`: คำนวณทุกครั้งที่บันทึกแล้วเขียนลงคอลัมน์ กรอง เรียง และใส่ `index` ได้เหมือน field อื่น ส่วน `'virtual'`: คำนวณทุกครั้งที่อ่าน ไม่มีคอลัมน์ |
| `deps` | field **ข้างๆ** ที่ค่ามาจาก (ในเอกสาร ใน group หรือในแถว) หน้า admin คำนวณใหม่เมื่อตัวใดตัวหนึ่งเปลี่ยน และ computed field ที่ขึ้นต่อกันจะคำนวณตามลำดับนั้น |
| `compute` | `({ data, siblingData, originalDoc, user, cms }) => value` เป็น async ได้ `data` คือทั้งเอกสาร `siblingData` คือ field ข้างๆ (แถวนั้น ใน array หรือ block) ส่วน `originalDoc` คือเอกสารที่บันทึกไว้ตอนแก้ไข |

ค่าในแถวและใน group คำนวณก่อนเสมอ ยอดรวมจึงบวกค่าที่คำนวณในแถวได้ ถ้าคืน `undefined` จะเก็บเป็น `null`

computed field เป็นได้แค่ `text`, `textarea`, `number`, `boolean`, `date`, `email`, `json` หรือ `select` แบบค่าเดียว
ตั้ง `required`, `defaultValue`, `localized` หรือ `hidden` ไม่ได้ และแบบ virtual ไม่มีคอลัมน์ให้ใส่ `unique` หรือ `index`
config จะแจ้งตั้งแต่ตอนโหลด รวมถึงกรณีที่ `deps` อ้าง field ที่ไม่ได้อยู่ข้างๆ หรือ field สองตัวขึ้นต่อกันเป็นวง

## stored หรือ virtual {#stored-or-virtual}

- **Stored** เมื่อต้องกรอง เรียง หรือค้นหาด้วยค่านี้ (`where: { total: { gte: 10000 } }`) แสดงเป็นคอลัมน์ในรายการ
  หรืออ่านด้วย SQL แลกกับคอลัมน์หนึ่งคอลัมน์และงานคำนวณทุกครั้งที่บันทึก
- **Virtual** เมื่อค่ามีไว้ให้คนอ่านเท่านั้น เช่น ข้อความสำหรับแสดงผล ถ้านำไปกรองหรือเรียงจะได้ error ที่บอกให้เปลี่ยนเป็น stored

ให้ `compute` ใช้แค่ข้อมูลในเอกสาร เพราะรันทุกครั้งที่บันทึก (stored) หรือทุกครั้งที่อ่าน (virtual)
ถ้าเรียกบริการอื่นในนั้น ทั้งการบันทึกและการอ่านจะช้า ค่าที่มาจาก collection อื่น (เช่น ยอดสั่งซื้อรวมของลูกค้า)
ให้อัปเดตจาก [hook](./hooks) `afterChange` หรือ [job](./jobs) แทน

## ในหน้า admin {#admin}

computed field แสดงแบบไม่มีช่องให้พิมพ์ เมื่อ field ใน `deps` เปลี่ยน หน้า admin รอ 300ms แล้วขอค่าจากเซิร์ฟเวอร์
(`POST /api/cms/<collection>/compute` หรือ `/<id>/compute` สำหรับเอกสารที่บันทึกแล้ว)
ยอดรวมจึงเปลี่ยนตามที่พิมพ์ก่อนกดบันทึก เซิร์ฟเวอร์รัน `compute` ตัวเดียวกับตอนบันทึก ค่าที่เห็นจึงตรงกับค่าที่บันทึก

## หลังแก้สูตร {#recompute}

ค่าแบบ stored คำนวณด้วยสูตรตอนที่บันทึกครั้งล่าสุด หลังเพิ่ม stored field ให้ collection ที่มีเอกสารอยู่แล้ว
หรือหลังแก้สูตร ให้คำนวณใหม่:

```bash [pm]
npx easy-cms recompute quotes
```

`easy-cms migrate:create` จะเตือนเมื่อ migration เพิ่ม stored computed field คำสั่ง `recompute`
ทำทีละชุดตาม id ไม่รัน hook, version หรือ webhook และไม่แตะ `updatedAt` ดู [CLI](./cli#recompute)
จากโค้ดใช้ `await cms.recompute('quotes')`

## Local API และ REST {#api}

| | |
|---|---|
| `cms.compute(collection, id \| null, data, options?)` | เอกสารตามที่จะอ่านได้ถ้าบันทึก `data` ทับ พร้อมค่า computed ทุกตัว ไม่เขียนอะไร ต้องมีสิทธิ์แก้ไข (หรือสร้าง) |
| `cms.computeGlobal(slug, data, options?)` | แบบเดียวกันสำหรับ global |
| `POST /api/cms/<collection>/compute`, `/<collection>/<id>/compute`, `/globals/<slug>/compute` | แบบเดียวกันผ่าน REST คืน `{ doc }` |

type ที่ infer จาก config (สิ่งที่ `cms.create` และ `cms.update` รับ), input ของ GraphQL และ tool ของ MCP ไม่มี computed field ในส่วนที่ส่งได้ ส่วนเอกสารที่อ่านมามีครบ

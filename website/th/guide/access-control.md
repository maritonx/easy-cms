# การควบคุมสิทธิ์ {#access-control}

::: info หน้านี้สอนอะไร
กำหนดว่าใครอ่าน สร้าง แก้ และลบได้ ทั้งระดับ collection ระดับเอกสาร และระดับ field

**ควรอ่านก่อน:** [การตั้งค่า](./configuration), [ผู้ใช้และการยืนยันตัวตน](./auth)
:::

กฎสิทธิ์คือฟังก์ชันใน config ซึ่งตัดสินว่า REST API (และหน้า admin ด้วย)
อนุญาตให้ผู้ใช้แต่ละคนทำอะไรได้บ้าง Local API เชื่อถือผู้เรียกและข้ามกฎเหล่านี้ เว้นแต่คุณจะร้องขอ

```ts
import { anyone, isAdmin, isStaff } from '@easy-cms/core'

{
  slug: 'posts',
  access: {
    read: anyone,
    create: isStaff,
    update: ({ user }) => user?.role === 'admin' || { author: { equals: user?.id } },
    delete: isAdmin,
  },
  fields: [/* … */],
}
```

## กฎ {#rules}

collection มี `read`, `create`, `update`, `delete` ส่วน global มี `read` และ `update`
แต่ละกฎรับ `{ user, id?, data? }` (`user` เป็น `null` เมื่อยังไม่ได้เข้าสู่ระบบ) และคืนค่า:

- `true` / `false` หรือ
- **where query**: อนุญาตการดำเนินการเฉพาะเอกสารที่ตรงเงื่อนไขเท่านั้น สำหรับ `read` จะใช้กรอง
  ผลลัพธ์ สำหรับ `update`/`delete` เอกสารต้องตรงเงื่อนไข ส่วน `create` ต้องคืนค่า boolean

การแก้ไขหรือลบเอกสารที่ผู้ใช้ไม่มีสิทธิ์แม้แต่อ่านจะตอบ `404` เหมือน id ที่ไม่มีอยู่ id จึงไม่บอกว่ามีเอกสารอะไรบ้าง
ส่วนเอกสารที่อ่านได้แต่แก้ไม่ได้จะตอบ `403`

where query ของ `update` ตรวจกับเอกสารตามที่เก็บอยู่ก่อนแก้ จึงบอกว่าผู้ใช้แก้เอกสารไหนได้ แต่ไม่ได้บอกว่าแก้เป็นค่าอะไรได้
คนที่แก้ออร์เดอร์ของสาขาตัวเองได้ก็ตั้ง `branch` เป็นสาขาอื่นได้ ให้คุมค่าด้วย [hook](./hooks) `beforeValidate`
ตาม[สูตรข้างล่าง](#branch-staff)

ทุกค่าใน where query ต้องมีค่า `{ branch: { equals: undefined } }` ทำให้ query ล้มด้วย error กฎที่สร้างจากข้อมูลของผู้ใช้
เช่น `user.branch` ควรคืน `false` ให้ผู้ใช้ที่ไม่มีค่านั้น

**หากไม่ได้กำหนดกฎ จะอนุญาตเฉพาะผู้ใช้ระบบจัดการที่เข้าสู่ระบบแล้วเท่านั้น** (`isStaff`) [สมาชิกของเว็บ](./members)
เช่น ลูกค้า ไม่นับ เนื้อหาสาธารณะต้องตั้งให้เป็นสาธารณะอย่างตั้งใจ เช่น `read: () => true` และให้สมาชิกเข้าถึงได้ด้วย `isSignedIn`

ตัวช่วย: `anyone`, `isStaff`, `isAdmin` และ `isSignedIn` โดย `isStaff` หมายถึงผู้ใช้ระบบจัดการ
[สมาชิกของเว็บ](./members) เช่น ลูกค้า ไม่นับ ส่วน `isSignedIn` นับด้วย `isAdmin` หมายถึง admin ของทั้งเว็บ
เมื่อใช้ [plugin multi-tenant](./multi-tenant) admin ของ tenant ไม่นับ

### รูปแบบที่ใช้บ่อย {#common-patterns}

```ts
// Visitors see published posts; editors see everything.
read: ({ user }) => (user ? true : { status: { equals: 'published' } }),

// Authors edit their own posts.
update: ({ user }) => (user?.role === 'admin' ? true : user ? { author: { equals: user.id } } : false),
```

### พนักงานสาขาเห็นเฉพาะออร์เดอร์ของสาขาตัวเองที่ต่ำกว่า 50,000 {#branch-staff}

ผู้ใช้ระบบจัดการแต่ละคนสังกัดสาขาหนึ่ง พนักงานเห็น แก้ และลบได้เฉพาะออร์เดอร์ของสาขาตัวเองที่ยอดต่ำกว่า 50,000
ส่วนออร์เดอร์ที่ใหญ่กว่านั้นเป็นของสำนักงานใหญ่ ซึ่ง admin เห็นทั้งหมด

```ts
import { type AccessArgs, ValidationError } from '@easy-cms/core'

const LIMIT = 50_000

const ownBranch = ({ user }: AccessArgs) => {
  if (user?.role === 'admin') return true
  if (!user?.branch) return false
  return { and: [{ branch: { equals: user.branch } }, { amount: { lt: LIMIT } }] }
}

collections: [
  { slug: 'branches', fields: [{ name: 'name', type: 'text' }] },
  { slug: 'users', fields: [{ name: 'branch', type: 'relationship', to: 'branches' }] },
  {
    slug: 'orders',
    access: {
      read: ownBranch,
      update: ownBranch,
      delete: ownBranch,
      create: ({ user }) => user?.role === 'admin' || Boolean(user?.branch),
    },
    hooks: {
      beforeValidate: [
        ({ data, user, slug }) => {
          // Admins, and your own code without a user, save as they like.
          if (!user || user.role === 'admin') return data
          if (typeof data.amount === 'number' && data.amount >= LIMIT)
            throw new ValidationError(slug, [
              { field: 'amount', message: 'Orders of 50,000 or more go to head office' },
            ])
          return { ...data, branch: user.branch }
        },
      ],
    },
    fields: [
      { name: 'number', type: 'text', required: true },
      { name: 'branch', type: 'relationship', to: 'branches', required: true },
      { name: 'amount', type: 'number', required: true, index: true },
    ],
  },
]
```

- **ฐานข้อมูลเป็นคนกรอง** กฎ `read` กลายเป็นส่วนหนึ่งของ query ทั้ง `totalDocs`, `totalPages`, `count` และ list กับยอดรวม
  ในระบบจัดการจึงนับเฉพาะออร์เดอร์ที่ผู้ใช้เห็นได้ และทุกหน้าได้เอกสารครบ ถ้าดึงเอกสารมาแล้วค่อยกรอง หน้าจะได้เอกสารไม่ครบ
  และยอดรวมจะนับสิ่งที่ผู้ใช้มองไม่เห็นด้วย
- **`update` และ `delete` ใช้กฎเดียวกัน** ออร์เดอร์ของสาขาอื่น หรือที่ยอด 50,000 ขึ้นไป ตอบ `404` เหมือนไม่มีอยู่
- **hook คุมให้สิ่งที่บันทึกอยู่ในกฎ** กฎตรวจออร์เดอร์ก่อนแก้ hook จึงใส่สาขาของพนักงานเองให้ทุกออร์เดอร์ที่เขาบันทึก
  และปฏิเสธยอด 50,000 ขึ้นไป (`400`) ส่วนโค้ดของคุณที่เรียก Local API โดยไม่มี `user` ไม่ถูกจำกัด
- **พนักงานที่ไม่มีสาขา** ถูกปฏิเสธ (`403`) แทนที่จะได้ query ที่ล้มเพราะค่าว่าง
- `user.branch` คือ id ที่เก็บอยู่บนผู้ใช้ relationship ของผู้ใช้ที่เข้าสู่ระบบไม่ถูก populate

ระบบจัดการยังแสดงช่องเลือกสาขาให้พนักงานเห็น และ hook จะเขียนทับค่านั้น ถ้าต้องการให้ช่องนี้อ่านได้อย่างเดียวสำหรับพนักงาน
ให้ใส่ `access: { update: ({ user }) => user?.role === 'admin' }` ที่ field นั้น ([สิทธิ์ระดับ field](#field-access))

## สิทธิ์ระดับ field {#field-access}

```ts
{ name: 'internalNotes', type: 'text', access: { read: ({ user }) => user !== null } }
{ name: 'featured', type: 'boolean', access: { update: ({ user }) => user?.role === 'admin' } }
```

field ที่อ่านไม่ได้จะถูกตัดออกจาก response (และจากหน้า admin) และใช้กรองหรือเรียงไม่ได้ (`403`) ส่วน field
ที่อัปเดตไม่ได้จะถูกละเว้นใน input (และแสดงเป็นแบบอ่านอย่างเดียวในหน้า admin)

`create` กำหนดว่าใครตั้งค่า field ได้ตอนสร้างเอกสาร ถ้าไม่ใส่ `update` จะใช้กับทั้งสองกรณี ตัวอย่างนี้ให้ทุกคนกรอกได้ครั้งแรก
แต่หลังจากนั้นเฉพาะ admin ที่แก้ได้:

```ts
{
  name: 'referrer',
  type: 'text',
  access: { create: () => true, update: ({ user }) => user?.role === 'admin' },
}
```

## เอกสารที่ถูก populate {#populated-documents}

เมื่อ response มีเอกสารที่เกี่ยวข้อง กฎ `read` ของ collection ที่เกี่ยวข้องจะมีผลด้วย:
เอกสารที่ผู้ใช้อ่านไม่ได้จะไม่ถูก populate

## ใน Local API {#in-the-local-api}

```ts
const user = await useEasyCMSUser(event) // or getEasyCMSUser(config) in Next.js
await cms.find('posts', { overrideAccess: false, user })
```

หากไม่ระบุ `overrideAccess: false` Local API จะทำได้ทุกอย่าง จึงมีไว้สำหรับโค้ดฝั่ง server ที่เชื่อถือได้

## Collection users ในตัว {#built-in-users-collection}

ผู้ใช้ที่เข้าสู่ระบบแล้วอ่านข้อมูล users ได้ admin สร้างและลบผู้ใช้ได้ ผู้ใช้อัปเดตข้อมูลของตัวเองได้แต่แก้
`role` หรือ `active` ของตัวเองไม่ได้ admin ที่ active คนสุดท้ายไม่สามารถถูกลดสิทธิ์ ปิดการใช้งาน หรือลบได้

## ขั้นต่อไป {#next-steps}

- [บทบาทและสิทธิ์จากหน้า admin](./roles): ให้ admin ติ๊กเลือกสิทธิ์ของแต่ละบทบาทได้โดยไม่ต้องเขียนโค้ด
- [Hooks](./hooks): รันโค้ดเมื่อเนื้อหาเปลี่ยน
- [ความปลอดภัย](./security): สิ่งที่ระบบป้องกันให้เพิ่มเติม

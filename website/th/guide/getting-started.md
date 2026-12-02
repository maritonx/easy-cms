# เริ่มต้นใช้งาน {#getting-started}

::: info หน้านี้สอนอะไร
เพิ่ม Easy CMS ให้โปรเจกต์ Nuxt หรือ Next.js (หรือรันแยกเอง) สร้างผู้ดูแลคนแรก และดึงเนื้อหาไปแสดงในหน้าเว็บ

**ควรอ่านก่อน:** [Easy CMS คืออะไร](./what-is-easy-cms)
:::

<Screenshot name="dashboard" alt="แดชบอร์ดของหน้า admin หลัง login" />

คุณต้องมีโปรเจกต์ Nuxt 4 หรือ Next.js 15+ และ Node.js 22.12 ขึ้นไป (ถ้าใช้ Nuxt ต้อง 22.19 ขึ้นไป) ใช้ framework อื่น หรือไม่ใช้เลย?
ให้รัน Easy CMS เป็น [standalone server](./standalone)

::: warning npm 9 สร้างแอป Nuxt ไม่ได้
ตรวจ `npm --version` ก่อน ถ้าเป็น npm 9 เช่นที่มากับแพ็กเกจ `nodejs` ของ Ubuntu 26.04 (npm 9.2)
`npm create nuxt` จะหยุดพร้อมข้อความ `Cannot read properties of null (reading 'edgesOut')` ให้อัปเดต npm
ด้วย `sudo npm install -g npm` หรือติดตั้ง Node จาก [NodeSource](https://github.com/nodesource/distributions)
หรือ [nvm](https://github.com/nvm-sh/nvm) แล้วลองใหม่ ส่วนแอป Next.js และ standalone server ติดตั้งด้วย npm 9 ได้ปกติ
:::

ยังไม่มีโปรเจกต์? สร้างด้วย `npx create-next-app@latest my-app --yes` หรือ `npm create nuxt@latest my-app`

## เพิ่ม Easy CMS {#add-easy-cms}

ในไดเรกทอรีโปรเจกต์ของคุณ:

```bash [pm]
npx create-easy-cms
```

คำสั่งนี้จะตรวจหา Nuxt หรือ Next.js ถามว่าจะใช้ฐานข้อมูลใด ติดตั้งแพ็กเกจ และ:

- สร้าง `easy-cms.config.ts` พร้อมตัวอย่าง collection `posts` และ global `site`
- เพิ่ม `EASY_CMS_SECRET` แบบสุ่มลงใน `.env`
- เพิ่ม `cms.db`, `uploads/`, `backups/` และ `.pglite/` ลงใน `.gitignore`
- **Nuxt:** เพิ่ม `@easy-cms/nuxt` ลงใน `modules`
- **Next.js:** สร้าง `app/api/cms/[[...path]]/route.ts` และ `app/admin/[[...path]]/route.ts`
  และครอบ `next.config.ts` ด้วย `withEasyCMS()`

ตัวเลือก: `--db sqlite|postgres`, `--pm npm|pnpm|yarn|bun`, `--yes` (ใช้ค่าเริ่มต้น), `--skip-install`, `--from <ลิงก์>`, `--template <ชื่อ>` รันซ้ำได้อย่างปลอดภัย คำสั่งในเอกสารมีแท็บของแต่ละ package manager และจำตัวที่คุณเลือกไว้


### จาก config ที่ทำใน Studio {#from-a-config-made-in-studio}

[Studio](./studio) ([studio.easycms.dev](https://studio.easycms.dev)) รัน config พร้อมหน้า admin ในเบราว์เซอร์ เริ่มได้จากเทมเพลต 10 แบบ
ปุ่ม **Use in a project** ในนั้นให้คำสั่งที่มี config อยู่ในลิงก์:

```bash
npm create easy-cms@latest -- --from "https://studio.easycms.dev/#v=…&c=…"
```

คำสั่งนี้เขียน `easy-cms.config.ts` ตามลิงก์ ใช้ฐานข้อมูลตาม adapter ใน config และติดตั้งแพ็กเกจ `@easy-cms` ที่ config import
โดยติดตั้งอย่างน้อยเวอร์ชันที่ลิงก์ทำไว้ ถ้าเวอร์ชันนั้นใหม่กว่า `create-easy-cms` (ลิงก์ที่เก่ากว่าได้เวอร์ชันปัจจุบัน ซึ่งรัน config นั้นได้)
config อยู่ในส่วน `#…` ของลิงก์ ซึ่งเบราว์เซอร์ไม่เคยส่งไปที่ server

### จากเทมเพลตของ Studio {#from-a-template}

เทมเพลตของ Studio (CRM, ระบบจองคิว, ร้านค้า, บล็อก ฯลฯ) เริ่มโปรเจกต์พร้อมข้อมูลตัวอย่างได้:

```bash
npm create easy-cms@latest -- my-crm --template crm
cd my-crm
npm run seed
npm run dev
```

คำสั่งนี้เขียน `easy-cms.config.ts` ของเทมเพลต และ `easy-cms/seed.ts` ที่มีข้อมูลตัวอย่าง
`npm run seed` (`easy-cms seed`) จะใส่ข้อมูลนั้นลงใน collection ที่ยังว่างอยู่
และสร้างผู้ใช้ให้ทุก role ที่ยังไม่มี เช่น `admin@example.com` และ `sales@example.com` พร้อมพิมพ์รหัสผ่านออกมา
(หรือใช้ค่าจาก `EASY_CMS_ADMIN_PASSWORD`) login ด้วยแต่ละ role เพื่อดูหน้าแอดมินที่ role นั้นเห็น
ถ้าใส่ชื่อเทมเพลตที่ไม่มี คำสั่งจะแสดงรายชื่อเทมเพลตทั้งหมด ซึ่งเป็นชุดเดียวกับใน [Studio](https://studio.easycms.dev) ที่ลองเล่นก่อนได้

## รันระบบ {#run-it}

```bash [pm]
npm run dev
```

เปิด `http://localhost:3000/admin` หากยังไม่มีผู้ใช้ หน้า admin
จะให้คุณสร้าง admin คนแรก หรือจะรัน `npx easy-cms admin:create` ก็ได้

ในช่วงพัฒนา (development) schema ของฐานข้อมูลจะเปลี่ยนตาม config ให้อัตโนมัติ แก้ไข
`easy-cms.config.ts` แล้วบันทึก หน้า admin จะแสดง field ใหม่ทันที

## อ่านเนื้อหา {#read-content}

::: code-group

```ts [Nuxt: server/api/posts.get.ts]
export default defineEventHandler(async () => {
  const cms = await useEasyCMS()
  return cms.find('posts', { sort: '-createdAt', limit: 10 })
})
```

```tsx [Next.js: app/page.tsx]
import { connection } from 'next/server'
import { Suspense } from 'react'
import { getEasyCMS } from '@easy-cms/next'
import config from '@/easy-cms.config'

export default function Home() {
  return (
    <Suspense fallback={<p>กำลังโหลด…</p>}>
      <Posts />
    </Suspense>
  )
}

async function Posts() {
  // อ่านใหม่ทุก request หน้าเว็บจึงแสดงสิ่งที่เพิ่งเผยแพร่
  await connection()
  const cms = await getEasyCMS(config)
  const { docs } = await cms.find('posts', { sort: '-createdAt', limit: 10 })
  return <ul>{docs.map((post) => <li key={post.id}>{post.title}</li>)}</ul>
}
```

:::

**Nuxt:** ถ้าโฟลเดอร์ `server/` เพิ่งสร้างใหม่ ให้รีสตาร์ต `npm run dev` เพื่อให้ Nuxt เห็นโฟลเดอร์นี้

**Next.js:** หน้านี้อ่าน CMS ใหม่ทุก request ด้วย `await connection()` ใน component ที่อยู่ใน
`<Suspense>` วิธีนี้ใช้ได้ทั้งตอนที่เปิดและไม่เปิด `cacheComponents` ใน `next.config.ts` (แอปใหม่จาก
`create-next-app` เปิดไว้ และในกรณีนั้นใช้ `export const dynamic` ไม่ได้)

โดยค่าเริ่มต้น `find` จะคืนเฉพาะเอกสารที่เผยแพร่แล้ว และ `post.title` มี type เป็น `string`
เพราะ config ระบุว่า field นี้เป็นข้อความที่จำเป็นต้องกรอก

## ขั้นต่อไป {#next-steps}

- สร้างทั้งระบบทีละขั้น: [CRM](./build-a-crm) หรือ[ระบบจองคิว](./build-a-booking-system)
- ออกแบบโครงสร้างเนื้อหา: [Configuration](./configuration) และ [Fields](./fields)
- กำหนดว่าใครทำอะไรได้บ้าง: [การควบคุมสิทธิ์](./access-control)
- ก่อน deploy ครั้งแรก: [Migration และการ deploy](./deployment)

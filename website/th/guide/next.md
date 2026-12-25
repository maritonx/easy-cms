# Next.js {#next-js}

::: info หน้านี้สอนอะไร
route handler ของ Next.js ติดตั้งหน้า admin และ API อย่างไร และดึงเนื้อหาใน server component อย่างไร

**ควรอ่านก่อน:** [เริ่มใช้งาน](./getting-started)
:::

`@easy-cms/next` รองรับ App Router ใน Next.js 15 ขึ้นไป

## การตั้งค่า {#setup}

`npx create-easy-cms` ทำขั้นตอนเหล่านี้ให้คุณ

**1. ครอบ `next.config.ts`** เพื่อให้ server build เก็บไฟล์ของหน้า admin, migration และไดรเวอร์
ฐานข้อมูลไว้ (โดยตั้งค่า `serverExternalPackages` และ `outputFileTracingIncludes`):

```ts
import type { NextConfig } from 'next'
import { withEasyCMS } from '@easy-cms/next/config'

const nextConfig: NextConfig = {}
export default withEasyCMS(nextConfig)
```

`withEasyCMS(nextConfig, options)` รับตัวเลือกเหล่านี้:

| ตัวเลือก | ค่าเริ่มต้น | |
|---|---|---|
| `configPath` | `easy-cms.config.ts` | path ไปยัง config ของ Easy CMS |
| `generator` | `true` | ส่ง header `X-Generator: Easy CMS` โดยไม่บอกเวอร์ชัน เพื่อให้เครื่องมือที่ตรวจว่าเว็บใช้ซอฟต์แวร์อะไรรู้จัก ตั้งเป็น `false` เพื่อปิด เว็บแบบ static export (`output: 'export'`) ไม่ส่ง header นี้ |

**2. เพิ่ม route handler** path ของ handler ต้องตรงกับ `routes.api` และ `admin.path`:

```ts
// app/api/cms/[[...path]]/route.ts
import { createRouteHandlers } from '@easy-cms/next'
import config from '@/easy-cms.config'
export const { GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS } = createRouteHandlers(config)
```

```ts
// app/admin/[[...path]]/route.ts
import { createAdminRouteHandlers } from '@easy-cms/next'
import config from '@/easy-cms.config'
export const { GET, HEAD } = createAdminRouteHandlers(config)
```

`createRouteHandlers(config, options)` รับตัวเลือกเหล่านี้ (`RouteHandlerOptions` ซึ่งเหมือน `ApiHandlerOptions`
ทั้งสองถูก export):

| ตัวเลือก | ค่าเริ่มต้น | |
|---|---|---|
| `basePath` | `routes.api` | ตำแหน่งที่ API อยู่ |
| `getClientIp` | — | `(request) => string \| undefined`: IP ของ client สำหรับจำกัดอัตราการเข้าสู่ระบบและ audit log ใช้ก่อน `trustProxy` |
| `trustProxy` | `false` | ใช้ที่อยู่ตัวสุดท้ายใน `X-Forwarded-For` (ดูด้านล่าง) และเชื่อ `X-Forwarded-Host` ในการตรวจ origin ของ CSRF บน Vercel และ Netlify ไม่ต้องตั้ง |
| `waitUntil` | `after` ของ Next.js | `(task, request) => void`: ให้ฟังก์ชันรันต่อสำหรับงานหลังตอบ request (backup, อีเมล, webhook) |

## การอ่านเนื้อหา {#reading-content}

```tsx
import { connection } from 'next/server'
import { Suspense } from 'react'
import { getEasyCMS, getEasyCMSUser } from '@easy-cms/next'
import config from '@/easy-cms.config'

type Params = Promise<{ slug: string }>

export default function PostPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <Post params={params} />
    </Suspense>
  )
}

async function Post({ params }: { params: Params }) {
  await connection() // อ่านใหม่ทุก request
  const { slug } = await params
  const cms = await getEasyCMS(config)
  const user = await getEasyCMSUser(config)
  const { docs } = await cms.find('posts', {
    where: { slug: { equals: slug } },
    overrideAccess: false,
    user,
    draft: user !== null,
    limit: 1,
  })
  // …
}
```

`getEasyCMS(config)` คืน instance เดียวต่อ server ซึ่งคงอยู่แม้มีการ hot reload ใช้ได้
ใน Server Components, Route Handlers และ Server Actions

## สิ่งที่ควรรู้ {#things-to-know}

- **ให้หน้าที่ดึงข้อมูลจาก CMS render ใหม่ทุก request**: เรียก `await connection()` (จาก `next/server`) ใน
  async component ที่อยู่ใน `<Suspense>` แบบตัวอย่างข้างบน วิธีนี้ใช้ได้ทั้งตอนที่เปิดและไม่เปิด `cacheComponents`
  ใน `next.config.ts` แอปใหม่จาก `create-next-app` เปิดไว้ และในกรณีนั้นใช้ `export const dynamic` ไม่ได้
  หรือจะ cache อย่างตั้งใจด้วย revalidation ก็ได้ มิฉะนั้น `next build` จะ prerender หน้าเหล่านั้นและ query ฐานข้อมูลตอน build
- `notFound()` ที่อยู่ใน `<Suspense>` จะแสดงหน้า not-found พร้อม `noindex` แต่ status ยังเป็น `200` เพราะ Next.js
  เริ่มส่งหน้าไปแล้ว ส่วน `generateMetadata` อยู่นอก `<Suspense>` ได้
- การจำกัดอัตราการเข้าสู่ระบบต้องรู้ IP ของ client บน Vercel และ Netlify หาได้เอง หลัง proxy อื่นที่เพิ่มที่อยู่ลงใน
  `X-Forwarded-For` ให้ใช้ `createRouteHandlers(config, { trustProxy: true })` ระบบจะใช้ที่อยู่ตัวสุดท้าย (ตัวที่ proxy ของคุณเพิ่ม)
- **Edge runtime:** `getEasyCMS()` ต้องใช้ Node.js runtime และจะแจ้งเมื่ออยู่ใต้
  `export const runtime = 'edge'` บน edge ให้อ่านผ่าน REST ด้วย
  [`@easy-cms/core/client`](./rest-api#reading-from-edge-runtimes) แบบที่
  [route `/edge`](https://github.com/maritonx/easy-cms/blob/main/examples/next-blog/app/edge/route.ts)
  ในตัวอย่างทำ หน้าที่อยู่ใต้ layout ที่เรียก `getEasyCMS()` จะเป็นหน้า edge ไม่ได้
- Next.js ตัดเครื่องหมาย slash ท้าย URL ออก หน้า admin จึงอยู่ที่ `/admin` (ไม่ใช่ `/admin/`)
- ถ้า `admin: { enabled: false }` ([ปิดหน้า admin](./admin#turning-it-off)) ไม่ต้องมี
  `app/admin/[[...path]]/route.ts` ถ้ายังมีอยู่ จะตอบ 404 และเขียน log ว่าลบได้
- ระหว่าง `next dev` การแก้ field หรือตัวเลือกจะโหลด CMS ใหม่ให้เอง แต่ถ้าแก้แค่โค้ดของ hook กฎสิทธิ์ หรือฟังก์ชันอื่นใน
  config ให้รีสตาร์ต dev server

ดู[ตัวอย่าง Next.js](https://github.com/maritonx/easy-cms/tree/main/examples/next-blog)

## ขั้นต่อไป {#next-steps}

- [Local API](./local-api): อ่านและเขียนเนื้อหาในโค้ดฝั่ง server
- [ตัวอย่างสด (live preview)](./live-preview): แสดงการแก้ที่ยังไม่บันทึกบนหน้าเว็บ

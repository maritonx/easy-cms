# Plugins {#plugins}

::: info หน้านี้สอนอะไร
วิธีใช้ plugin และเขียน plugin เองด้วย field, REST endpoint และ component ในหน้า admin

**ควรอ่านก่อน:** [การตั้งค่า](./configuration), [Hooks](./hooks)
:::

plugin คือฟังก์ชันที่รับ config ของคุณเข้ามาแล้วคืน config ใหม่ จึงเพิ่ม field, collection, hook,
[REST endpoint](#endpoints) และ [admin components](#admin-components) ได้

```ts
import { seoPlugin } from '@easy-cms/plugin-seo'

export default defineConfig({
  // …
  plugins: [seoPlugin({ collections: ['posts'] })],
})
```

plugin ทำงานตามลำดับก่อนการตรวจสอบ config ถ้า plugin ตั้งค่าผิด ระบบจะแจ้งเหมือนกับที่คุณตั้งค่าผิดเอง

## Plugin ทางการ {#official-plugins}

| แพ็กเกจ | |
|---|---|
| [`@easy-cms/plugin-mcp`](./mcp) | MCP server ให้ผู้ช่วย AI (Claude, Cursor, VS Code) อ่านและเขียนเนื้อหาด้วย API key |
| [`@easy-cms/plugin-seo`](./seo) | ชื่อ คำอธิบาย และรูปสำหรับแชร์ พร้อมตัวนับความยาว ตัวอย่างผลการค้นหา และปุ่มสร้างให้ในหน้า admin และ metadata ของหน้าเว็บสำหรับ Nuxt และ Next.js |

plugin จากคนอื่นตั้งชื่อว่า `easy-cms-plugin-*` และมี keyword `easy-cms-plugin` บน npm

## เขียน plugin เอง {#writing-a-plugin}

รับตัวเลือก คืนค่า `(config) => config` และต่อเพิ่มจากของเดิมแทนการเขียนทับ:

```ts
import type { Field, Plugin } from '@easy-cms/core'

const minutes = (text: unknown) => Math.ceil(String(text ?? '').split(/\s+/).length / 200)

export function readingTime(options: { collections: string[] }): Plugin {
  const field: Field = { name: 'readingTime', type: 'number', admin: { position: 'sidebar' } }
  return (config) => ({
    ...config,
    collections: config.collections?.map((c) =>
      options.collections.includes(c.slug)
        ? {
            ...c,
            fields: [...c.fields, field],
            hooks: {
              ...c.hooks,
              beforeChange: [
                ...(c.hooks?.beforeChange ?? []),
                ({ data }) => ({ ...data, readingTime: minutes(data.excerpt) }),
              ],
            },
          }
        : c,
    ),
  })
}
```

ถ้าตัวเลือกผิด (เช่น slug ที่ไม่มี หรือชื่อ field ที่ถูกใช้แล้ว) ให้ throw `Error` ระบบจะหยุดตอนเริ่มทำงานและแสดงข้อความของคุณ

### ตั้งชื่อ plugin {#naming-your-plugin}

ส่งชื่อแพ็กเกจและเวอร์ชันให้ `definePlugin` แล้ว admin จะเห็นบนแดชบอร์ด (กล่องระบบ) ซึ่งช่วยได้มากตอนมีคนแจ้งปัญหา:

```ts
import { definePlugin } from '@easy-cms/core'
import pkg from '../package.json' with { type: 'json' }

export const readingTime = (options: { collections: string[] }) =>
  definePlugin((config) => ({ /* … */ ...config }), {
    name: pkg.name,
    version: pkg.version,
    apiVersion: 1,
  })
```

plugin ที่ไม่มีชื่อจะถูกนับรวมว่า "ไม่มีชื่อ" plugin ทางการทุกตัวตั้งชื่อตัวเองแล้ว

`apiVersion` (ไม่ใส่ก็ได้) คือเวอร์ชันของ plugin API ที่ plugin เขียนไว้ใช้ ดูได้จาก `PLUGIN_API_VERSION`
ที่ export จาก `@easy-cms/core` และ `@easy-cms/core/plugin` ถ้า plugin เขียนไว้สำหรับเวอร์ชันอื่น ระบบจะหยุดตอนเริ่มทำงาน
ด้วย `ConfigError` ที่บอกว่าต้องอัปเกรดอะไร (Easy CMS หรือ plugin) ถ้าไม่ใส่จะข้ามการตรวจนี้

adapter (ฐานข้อมูล storage อีเมล และ auth provider) ทำแบบเดียวกันได้: ใส่ `apiVersion: 1` ใน object
ของ adapter เพื่อตรวจกับ `ADAPTER_API_VERSION` จาก `@easy-cms/core`

### ใส่ type ให้ plugin {#typing-your-plugin}

type ของเอกสารอนุมานจาก config และ type มองไม่เห็นสิ่งที่ `Plugin` ธรรมดาเพิ่ม `post.readingTime` จึงไม่มีอยู่ในสายตาของ
TypeScript `definePlugin` ใช้บอก type ว่า plugin เพิ่มอะไร เขียนแบบเดียวกับ field ใน config และ type parameter แบบ
`const` จะเก็บชื่อ collection ที่ผู้ใช้ส่งมา

```ts
import { definePlugin } from '@easy-cms/core'

type ReadingTimeField = { readonly name: 'readingTime'; readonly type: 'number' }

export function readingTime<const S extends string>(options: { collections: readonly S[] }) {
  return definePlugin<{ fields: { [K in S]: readonly [ReadingTimeField] } }>((config) => ({
    // … เหมือนด้านบน
  }))
}

// readingTime({ collections: ['posts'] }) → `post.readingTime: number | null | undefined`
```

`definePlugin<T>` คืน plugin เดิมไม่เปลี่ยน ส่วน `T` มีได้สามส่วน

| | |
|---|---|
| `fields` | field ที่เพิ่มให้ collection ระบุตาม slug |
| `globalFields` | field ที่เพิ่มให้ global ระบุตาม slug |
| `collections` | collection ทั้งตัวที่ plugin เพิ่ม เช่น `[{ readonly slug: 'redirects'; readonly fields: readonly [...] }]` |

plugin ทางการทำแบบเดียวกัน `post.meta` (SEO), `page.path` และ `page.breadcrumbs` (หน้าย่อย) และ collection
`redirects` กับ `forms` จึงมี type ครบ ถ้าตัวเลือกไม่ใช่ค่า literal (เช่นตัวแปร `string[]`) field ของ plugin จะไม่ถูกเพิ่ม
แทนที่จะเพิ่มให้ทุก collection

ถ้าแพ็กเกจของคุณมีโค้ดที่รันใน browser ด้วย (เช่น `seoMeta`) อย่าดึง core เข้าไป ให้ใช้แค่ type แทนการ import
`definePlugin` คือ `return plugin as TypedPlugin<…>`

## Endpoints {#endpoints}

`endpoints` เพิ่ม route ให้ REST API ใต้ `routes.api` (`/api/cms`):

```ts
import { UnauthorizedError } from '@easy-cms/core'

// ใน config หรือให้ plugin เพิ่ม
endpoints: [
  {
    path: '/stats/:collection',
    method: 'get',
    handler: async ({ params, user, cms }) => {
      if (!user) throw new UnauthorizedError()
      const totalDocs = await cms.count(params.collection, { user, overrideAccess: false })
      return { totalDocs }
    },
  },
],
```

handler ได้รับ:

| | |
|---|---|
| `request`, `url` | `Request` แบบ Web และ URL ของมัน |
| `params` | ค่าของ segment แบบ `:name` |
| `user` | ผู้ใช้ที่ login อยู่ (session cookie หรือ Bearer token) หรือ `null` |
| `cms` | [Local API](./local-api) ส่ง `{ user, overrideAccess: false }` เพื่อใช้กฎสิทธิ์ของผู้ใช้ |
| `json()` | body แบบ JSON ต้องเป็น object ขนาดไม่เกิน 1 MB |

คืนค่าใดก็ได้เพื่อส่งเป็น JSON หรือคืน `Response` สำหรับแบบอื่น ถ้าจะตอบ error ในรูปแบบของ API ให้ throw
`UnauthorizedError`, `ForbiddenError`, `NotFoundError` หรือ `ValidationError` จาก `@easy-cms/core`

- `access` บอกว่าใครเรียกได้ ก่อน handler ทำงาน: `false` ตอบ `401` เมื่อไม่มีผู้ใช้ และ `403` เมื่อมี
  ได้รับ `{ user, context, request, url, params, cms }`:

  ```ts
  { path: '/reports/sales', method: 'get', access: ({ user }) => user?.role === 'admin', handler }
  ```

- การเขียนข้อมูลจาก browser ต้องผ่าน[การตรวจ CSRF](./security)เหมือน API ในตัว
- segment แรกห้ามเป็น slug ของ collection หรือชื่อที่ API ในตัวใช้: `users`, `globals`, `admin`, `jobs`,
  `media`, `api-keys`, `auth` รวมถึง `system`, `health`, `internal` (กันไว้สำหรับเวอร์ชันถัดไป) path แบบนี้
  จะ error ตั้งแต่ตอนเริ่มระบบ ให้ขึ้นต้นด้วยชื่อ plugin เช่น `/seo/generate`
- segment ที่ตายตัวชนะ parameter: `/stats/summary` มาก่อน `/stats/:collection`
- request ที่ path ตรงแต่ method ไม่ตรง จะส่งต่อไปที่ API ในตัว ถ้า API ในตัวก็ไม่มี route นั้น จะได้ `405`
  พร้อม header `Allow`
- `root: true` เสิร์ฟ path จาก root ของเว็บแทน เช่น `/robots.txt` มีแต่[standalone server](./standalone)ที่เสิร์ฟ
  endpoint แบบนี้ เพราะแอป Nuxt หรือ Next.js เป็นเจ้าของ root เอง plugin ที่มี root endpoint จึงควรมี helper
  ให้แอปใช้ใน route ของตัวเองด้วย (แบบ[plugin SEO](./seo#robots-txt)) path แบบ root อยู่ใต้ `routes.api`,
  หน้า admin, `/healthz` หรือ `/readyz` ไม่ได้

## Admin components {#admin-components}

หน้า admin build มาสำเร็จแล้ว plugin จึงเพิ่ม UI ด้วย **Web Components**: custom element ที่หน้า admin
สร้างขึ้นแล้วส่งสถานะของหน้าแก้ไขให้ ใช้ได้กับทุก framework (หรือไม่ใช้เลยก็ได้) และยังทำงานได้แม้โค้ดภายในของหน้า admin เปลี่ยน

ใช้ได้ใน field และหน้าแก้ไข:

```ts
fields: [
  // แทนช่องกรอก หน้า admin ยังแสดงชื่อ field และข้อความ error ให้
  { name: 'color', type: 'text', admin: { component: 'ecms-color-picker' } },
  // ต่อท้าย field
  { name: 'summary', type: 'textarea', admin: { after: [{ tag: 'ecms-word-count', props: { max: 80 } }] } },
],
admin: {
  // กล่องในแถบข้างของหน้าแก้ไข (ทั้ง collection และ global)
  sidebar: ['ecms-checklist'],
  // ข้างปุ่มบันทึกและเผยแพร่ (ทั้ง collection และ global)
  edit: { header: ['ecms-translate-button'] },
  // เหนือรายการของ collection เช่น ตัวกรองของคุณเอง
  list: { header: ['ecms-region-filter'] },
},
```

component คือชื่อ custom element (ตัวพิมพ์เล็ก มี `-` เช่น `acme-color-picker`) หรือ `{ tag, props }` โดย `props` ต้องเป็น JSON ธรรมดา
element จะได้รับค่านี้เป็น `options`

### หน้าของ plugin และกล่องบนแดชบอร์ด {#pages-and-dashboard-panels}

<Screenshot name="forms-overview" alt="หน้าภาพรวมฟอร์มของ form builder: ข้อมูลที่ส่งมารายวันและแยกตามฟอร์ม" />

plugin มี **หน้าของตัวเอง** และ **กล่องบนแดชบอร์ด** ได้ด้วย เช่น หน้ารายงาน:

```ts
admin: {
  pages: [
    {
      path: 'site-stats',                         // /admin/p/site-stats
      label: { en: 'Site stats', th: 'สถิติเว็บไซต์' },
      icon: 'chart-column',
      component: 'ecms-site-stats',
      group: 'content',                           // หรือ 'settings' หรือ false: ไม่แสดงในเมนู
      access: ({ user }) => user.role === 'admin', // ค่าเริ่มต้น: ทุกคนที่ login
    },
  ],
  dashboard: [
    { component: 'ecms-visits-widget', width: 'half' }, // คอลัมน์ข้าง หรือ 'full': ด้านล่าง
  ],
},
```

กล่องบนแดชบอร์ดใส่ `id` ได้ [บทบาท](./roles#setting-it-up) ให้สิทธิ์กล่องตาม `id` นี้ (`widget:<id>`)
เปลี่ยน tag แล้วสิทธิ์จึงยังอยู่ ค่าเริ่มต้นคือ tag

- หน้า admin วาดส่วนหัวของหน้าให้ (ใช้ `label` เป็นหัวข้อและชื่อแท็บของ browser) element วาดส่วนที่เหลือ
  กล่องบนแดชบอร์ดอยู่ต่อจากกล่องที่มีอยู่เดิมตามลำดับใน config: `half` (ค่าเริ่มต้น) อยู่คอลัมน์ข้าง
  ข้างฉบับร่างรอตรวจและรายการแก้ไขล่าสุด ส่วน `full` อยู่ใต้ทั้งสองคอลัมน์ บนมือถือเรียงเป็นคอลัมน์เดียว
- `access` ตรวจฝั่ง server: หน้าและกล่องที่ผู้ใช้ไม่มีสิทธิ์จะไม่ปรากฏใน admin ของเขา แต่เป็นแค่การซ่อน
  endpoint ที่ส่งข้อมูลให้ต้องตรวจสิทธิ์อีกครั้งเสมอ
- path ของหน้าใช้ตัวพิมพ์เล็ก ตัวเลข และ `-` และต้องไม่ซ้ำกัน
- หน้าจะได้รับ `route`: ส่วนที่อยู่ต่อจาก path ของหน้า (`/admin/p/site-stats/2026` → `subpath: '2026'`)
  และ query ถ้าจะเปลี่ยนค่าเหล่านี้หรือเปิดหน้าอื่นใน admin ให้ส่ง `navigate`:
  `this.dispatchEvent(new CustomEvent('navigate', { detail: '/p/site-stats?range=30' }))`
  เก็บสถานะอย่างแท็บหรือช่วงวันที่ไว้ในที่อยู่ จะได้ไม่หายเมื่อรีเฟรชและส่งลิงก์ให้คนอื่นได้

### ไฟล์ module {#the-module}

รวม element ไว้ในไฟล์ ES module ไฟล์เดียวที่ไม่ import อะไร แล้วระบุใน `admin.modules`
เป็น export ของแพ็กเกจ หรือ path จาก root ของโปรเจกต์:

```ts
admin: { modules: ['./admin/color-picker.js'] }            // ของคุณเอง
admin: { modules: ['@acme/easy-cms-plugin-color/admin'] }  // จากแพ็กเกจ
```

plugin เพิ่ม module ของตัวเองได้แบบนี้:
`admin: { ...config.admin, modules: [...(config.admin?.modules ?? []), '@acme/easy-cms-plugin-color/admin'] }`

server หาไฟล์ให้ (export ของแพ็กเกจต้องมี condition `default`) แล้วส่งให้ผู้ใช้ที่ login แล้วที่
`<api>/admin/ui/modules/<n>.js` หน้า admin จะ import ทุก module หลัง login ห้ามใช้ URL ของเว็บอื่น
ถ้า module โหลดไม่ได้ หน้า admin ยังใช้งานได้และแจ้งว่า component ไหนหายไป

```js
// admin/color-picker.js
class ColorPicker extends HTMLElement {
  #input = document.createElement('input')

  constructor() {
    super()
    this.#input.type = 'color'
    // event `change` ที่มีค่าใหม่ใน `detail` จะตั้งค่าให้ field
    this.#input.addEventListener('input', () =>
      this.dispatchEvent(new CustomEvent('change', { detail: this.#input.value })),
    )
    this.attachShadow({ mode: 'open' }).append(this.#input)
  }

  set value(value) {
    this.#input.value = value ?? '#000000'
  }

  set readOnly(readOnly) {
    this.#input.disabled = readOnly
  }
}
customElements.define('ecms-color-picker', ColorPicker)
```

### สิ่งที่ element ได้รับ {#what-the-element-receives}

หน้า admin ตั้ง property เหล่านี้ และตั้งใหม่ทุกครั้งที่ฟอร์มเปลี่ยน:

| Property | |
|---|---|
| `apiVersion` | `1` จะเพิ่มเฉพาะเมื่อมีการเปลี่ยนที่ทำให้ component เดิมพัง |
| `value` | ค่าของ field (สำหรับ component ของ field) |
| `path` | path ของ field เช่น `meta.title` (สำหรับ component ของ field) |
| `field` | field ตามที่หน้า admin เห็น: `name`, `type`, `label`, `maxLength`… |
| `label` | ชื่อ field ในภาษาของหน้า admin |
| `doc` | ค่าทั้งฟอร์มที่กำลังแก้และยังไม่ได้บันทึก (เป็นสำเนา) |
| `collection` / `global` | slug ของสิ่งที่กำลังแก้ |
| `id` | id ของเอกสาร เป็น `null` ระหว่างสร้างใหม่ |
| `locale` | ภาษาของเนื้อหาที่กำลังแก้ หรือ `null` ถ้าไม่ได้เปิดหลายภาษา |
| `uiLocale` | ภาษาของหน้า admin: `en` หรือ `th` |
| `readOnly` | ผู้ใช้แก้ไขไม่ได้ |
| `options` | `props` ของ component |
| `api(method, path, body?)` | เรียก REST API ในนามผู้ใช้ที่ login อยู่ (แนบ cookie และ CSRF ให้แล้ว) เช่น endpoint ของ plugin |
| `user` | ผู้ใช้ที่ login อยู่: `id`, `email`, `role` |
| `route` | บนหน้าของ plugin: `{ subpath, query }` ที่อยู่ต่อจาก path ของหน้า ที่อื่นเป็น `undefined` |
| `query` | เหนือรายการ (`list.header`) และใน layout ของรายการ: `{ where, sort, search, page, limit }` ที่อื่นเป็น `undefined` |
| `docs`, `total`, `totalMore`, `page`, `totalPages`, `selection`, `loading` | ใน layout ของรายการ (`list.layouts`): ดู [layout ของรายการ](#list-layouts) ที่อื่นเป็น `undefined` |
| `errors` | แทนฟอร์ม (`edit.component`): path ของ field → ข้อความผิดพลาดหลังบันทึก ที่อื่นเป็น `undefined` |

และฟัง event เหล่านี้:

| Event | `detail` | |
|---|---|---|
| `change` | ค่าใหม่ | ตั้งค่าให้ field (สำหรับ component ของ field) |
| `set-field` | `{ path, value }` | ตั้งค่าให้ field ใดก็ได้ในฟอร์ม เช่น `meta.title` จากปุ่มสร้างให้ |
| `navigate` | path ภายใน admin | เปิดหน้านั้น เช่น `/collections/posts` หรือ `/p/site-stats?range=30` |
| `query` | `{ where?, sort?, search?, page? }` | เหนือรายการและใน layout: โหลดรายการใหม่ และ URL เปลี่ยนตาม |
| `select` | id หลายตัว | ใน layout: เอกสารที่เลือก สำหรับแถบคำสั่งของเอกสารที่เลือก |
| `open` | id | ใน layout: เปิดเอกสาร เหมือนคลิกแถวในตาราง |

การเปลี่ยนแปลงจะยังไม่ถูกบันทึกจนกว่าผู้แก้จะกดบันทึก

### เหนือรายการ {#list-header}

component ใน `list.header` ได้ `query` ของรายการ และส่ง `query` เพื่อเปลี่ยนได้ `where` คือตัวกรองของรายการตามที่แผงตัวกรอง
แสดง: field พร้อมตัวดำเนินการ รวมกันใน `and` (`{}` ถ้าไม่มี) `where` ที่ส่งไป**แทนที่**ตัวกรองเดิมและแสดงในแผงตัวกรอง
ผู้ใช้จึงเห็นว่าอะไรกรองรายการอยู่ ลบออกได้ และบันทึกเป็น saved view ได้ ถ้าจะเก็บเงื่อนไขของผู้ใช้ไว้ ให้เพิ่มของคุณต่อท้าย:

```js
// ตัวกรองภูมิภาค: เงื่อนไขของผู้ใช้ ไม่รวมภูมิภาคเดิม แล้วเพิ่มภูมิภาคใหม่
const others = (this.query.where.and ?? []).filter((c) => !('region' in c))
this.dispatchEvent(
  new CustomEvent('query', {
    detail: { where: { and: [...others, { region: { equals: 'north' } }] } },
  }),
)
```

แผงตัวกรองแสดง `or` ไม่ได้ จึงไม่นำมาใช้ การเปลี่ยนตัวกรอง การเรียง หรือคำค้น จะกลับไปหน้าแรก ยกเว้นส่ง `page` มาด้วย

### Layout ของรายการ {#list-layouts}

`list.layouts` เพิ่มรูปแบบการแสดงเอกสารของ collection นอกจากตาราง ปฏิทิน และบอร์ด เช่น การ์ด แผนที่ หรือแกลเลอรี
แต่ละ layout เป็นปุ่มในตัวสลับ **แสดงเป็น** ของรายการ และ component ของคุณวาดเอกสารแทนตารางและปุ่มเปลี่ยนหน้า
ช่องค้นหา ตัวกรอง saved view ปุ่มเหนือรายการ และแถบของเอกสารที่เลือก ยังเป็นของ admin เหมือนเดิม

```ts
admin: {
  list: {
    layouts: [
      {
        name: 'cards', // ?show=cards
        label: { en: 'Cards', th: 'การ์ด' },
        icon: 'layout-grid',
        component: 'ecms-product-cards',
        limit: 48, // จำนวนเอกสารต่อครั้ง ค่าเริ่มต้นคือจำนวนต่อหน้าของรายการ
      },
    ],
  },
},
```

| ตัวเลือก | |
|---|---|
| `name` | **ต้องมี** ใช้ในที่อยู่ของหน้า `?show=<name>`: ตัวพิมพ์เล็ก ตัวเลข และ `-` ห้ามเป็น `list`, `calendar` หรือ `board` |
| `label` | **ต้องมี** ข้อความบนปุ่มในตัวสลับ |
| `icon` | ไอคอนของปุ่ม ค่าเริ่มต้น `layout-grid` |
| `component` | **ต้องมี** Web Component จาก `admin.modules` |
| `default` | รายการเปิดด้วย layout นี้แทนตาราง ตั้งได้ไม่เกินหนึ่ง layout |
| `limit` | จำนวนเอกสารที่ได้ต่อครั้ง ไม่เกิน 1000 ค่าเริ่มต้นคือจำนวนต่อหน้าที่ผู้ใช้เลือก |

`list.table: false` เอาตารางออก รายการจะเปิดด้วย layout ที่เป็น `default` หรือ layout แรก

component ได้ `query` ของรายการ และ:

| Property | |
|---|---|
| `docs` | เอกสารของหน้านี้ แบบเดียวกับที่ตารางแสดง (รวมฉบับร่าง) |
| `total` | จำนวนที่ตรงเงื่อนไข เป็น `null` ระหว่างนับ นับได้ถึง 10,000 ถ้าเกิน `totalMore` เป็น `true` |
| `page`, `totalPages` | หน้าปัจจุบัน และจำนวนหน้า (`null` ระหว่างนับ) |
| `selection` | id ที่เลือกไว้ |
| `loading` | เป็น `true` ระหว่างโหลดรายการ |

component ส่ง `query` เพื่อเปลี่ยนตัวกรอง การเรียง คำค้น หรือหน้า (เช่น `{ page: 2 }`) ส่ง `select` พร้อม id
ที่เลือก และส่ง `open` พร้อม id ถ้า layout ในลิงก์เก่าหรือ saved view ไม่มีใน config แล้ว รายการจะแสดงเป็นตาราง
ถ้าไม่มีเอกสาร `docs` จะว่าง ให้ layout แสดงข้อความเอง ตัวอย่าง standalone มี layout แบบการ์ดของ posts อยู่ใน
[`examples/standalone/admin/list-tools.js`](https://github.com/maritonx/easy-cms/blob/main/examples/standalone/admin/list-tools.js)

### แทนฟอร์ม {#edit-component}

`admin.edit.component` ให้คุณวาดฟอร์มของหน้าแก้ไขเอง ทั้ง collection และ global เช่น การจองที่เป็นขั้นตอนทีละหน้า
หรือฟอร์มที่จัดหน้าเหมือนเอกสารที่จะได้ component ของคุณแทนที่ชื่อ field ต่าง ๆ และแท็บ ส่วน field ที่ `position: 'sidebar'`
แผงด้านข้าง ปุ่มบันทึกและเผยแพร่ ประวัติเวอร์ชัน และส่วนอื่นของหน้ายังเป็นของ admin ใช้ทั้งตอนสร้าง ตอนแก้ไข ใน drawer
(`editIn: 'drawer'`) และกับ global

```ts
admin: {
  edit: { component: 'ecms-booking-form' },
},
```

component ได้ [property ปกติ](#what-the-element-receives) (`doc` คือฟอร์มที่กำลังแก้) และ `errors`: หลังบันทึก
คือ path ของ field (`email`, `meta.title`) → ข้อความผิดพลาด ถ้าไม่มีอะไรผิดเป็น `{}` component เปลี่ยนค่า field ด้วย
`set-field` และ admin บันทึกเหมือนฟอร์มของตัวเอง ถ้าตั้ง `id="field-<path>"` ให้ช่องกรอก (เปลี่ยนจุดเป็น `-` เช่น
`field-meta-title`) สรุปข้อผิดพลาดเหนือฟอร์มซึ่งแสดงทุกข้อผิดพลาด จะลิงก์ไปที่ช่องนั้นและ focus ให้

วาดช่องกรอกครั้งเดียว แล้วอัปเดตค่าเมื่อ `doc` เปลี่ยน ยกเว้นช่องที่กำลังพิมพ์อยู่ เพื่อไม่ให้ focus หลุด เพราะคุณวาดฟอร์มเองทั้งหมด
การตรวจข้อมูลบนหน้าและการเข้าถึงจึงเป็นหน้าที่ของคุณ เช่น label, `aria-invalid` และข้อความผิดพลาดข้างช่องกรอก
`admin.layout` จะไม่แสดง จึงตั้งทั้งสองอย่างพร้อมกันไม่ได้ global **Contact** ในตัวอย่าง standalone มีฟอร์มแบบนี้อยู่ใน
[`examples/standalone/admin/contact-form.js`](https://github.com/maritonx/easy-cms/blob/main/examples/standalone/admin/contact-form.js)

### Vue, React หรือ Svelte {#frameworks}

เขียน component ด้วย framework ที่ใช้อยู่ แล้วให้ `easy-cms build:admin` แปลงเป็น module ให้ คำสั่งนี้ build ไฟล์ `.vue`,
`.tsx`/`.jsx` และ `.svelte` ด้วย Vite แล้วห่อแต่ละไฟล์เป็น custom element ที่ใช้ชื่อไฟล์เป็นชื่อ tag

```bash [pm]
npm install -D @easy-cms/admin-build @vitejs/plugin-vue   # Vue (3.5 ขึ้นไป)
npm install -D @easy-cms/admin-build @vitejs/plugin-react # React (18 ขึ้นไป)
npm install -D @easy-cms/admin-build @sveltejs/vite-plugin-svelte svelte # Svelte 5
```

```text
admin/components/
  acme-word-count.vue      → <acme-word-count>
  acme-color-picker.tsx    → <acme-color-picker>
```

แต่ละ component ได้ [property ด้านบน](#what-the-element-receives) เป็น props ชื่อเดียวกัน และได้ฟังก์ชันอีก 3 ตัวที่ส่ง event
คือ `change(value)`, `setField(path, value)` และ `navigate(path)` ใส่ type ด้วย `AdminComponentProps<Value, Options>`
จาก `@easy-cms/core`:

::: code-group

```vue [Vue]
<script setup lang="ts">
import type { AdminComponentProps } from '@easy-cms/core'

const props = defineProps<AdminComponentProps<string, { max: number }>>()
</script>

<template>
  <input :value="props.value" :disabled="props.readOnly" @input="props.change(($event.target as HTMLInputElement).value)" />
  <span>{{ props.value?.length ?? 0 }} / {{ props.options.max }}</span>
</template>
```

```tsx [React]
import type { AdminComponentProps } from '@easy-cms/core'

export default function WordCount({ value, readOnly, options, change }: AdminComponentProps<string, { max: number }>) {
  return (
    <>
      <input value={value ?? ''} disabled={readOnly} onChange={(e) => change(e.target.value)} />
      <span>{value?.length ?? 0} / {options.max}</span>
    </>
  )
}
```

```svelte [Svelte]
<script lang="ts">
  import type { AdminComponentProps } from '@easy-cms/core'

  let { value, readOnly, options, change }: AdminComponentProps<string, { max: number }> = $props()
</script>

<input value={value ?? ''} disabled={readOnly} oninput={(e) => change(e.currentTarget.value)} />
<span>{value?.length ?? 0} / {options.max}</span>
```

:::

จากนั้น build ใส่ module ใน config และ build ก่อนแอปทุกครั้งที่ deploy:

```bash [pm]
npx easy-cms build:admin            # → admin/dist/components.js
npx easy-cms build:admin --watch    # ระหว่างพัฒนา: reload หน้า admin เพื่อดูผล
```

```ts
admin: { modules: ['./admin/dist/components.js'] }
```

```json
"build": "easy-cms build:admin && next build"
```

- ทุก component ใน `admin/components/` รวมอยู่ใน module เดียว framework จึงถูกรวมแค่ครั้งเดียว module ยังไม่มี import
  แต่ละ module จึงมี framework ของตัวเองอยู่ข้างใน (React เพิ่มประมาณ 45 KB หลัง gzip) ถ้าระบุชื่อไฟล์ จะได้ module แยกต่อไฟล์:
  `easy-cms build:admin admin/components/acme-word-count.vue`
- สไตล์ของ component (`<style>`, ไฟล์ `.css` ที่ import) ถูกใส่ใน shadow root ของ element และใช้
  [CSS variables ของ admin](#styling) ได้ ทุก element ใน module เดียวกันใช้ stylesheet ร่วมกันชุดเดียว
- ใช้ Tailwind CSS v4 พร้อมธีมของ admin ได้ด้วย: [Tailwind CSS](./admin-theme#tailwind)
- Vue ได้เฉพาะ props ที่ประกาศไว้ (`defineProps`) การอ่าน type จาก `@easy-cms/core` ต้องมี TypeScript ในโปรเจกต์
- ตอน build ไม่ตรวจ type ให้รัน `vue-tsc`, `tsc` หรือ `svelte-check` เหมือนโค้ดส่วนอื่น
- Nuxt: `tsconfig.json` ของโปรเจกต์ชี้ไปที่ไฟล์ใน `.nuxt/` จึงต้องรัน `nuxi prepare` ก่อน:
  `"build": "nuxi prepare && easy-cms build:admin && nuxi build"`
- ใส่ `admin/dist/` ใน `.gitignore` ส่วน plugin ให้ build module ก่อน publish แล้วส่งไปในแพ็กเกจ

ตัวอย่างมีอย่างละตัว: Vue ใน `examples/nuxt-blog`, React ใน `examples/next-blog` และ Svelte ใน `examples/standalone`
(`admin/components/example-excerpt-tools`)

### การจัดสไตล์ {#styling}

สไตล์ใน shadow root ไม่รั่วเข้าหรือออก แต่ CSS variable ผ่านเข้าไปได้ ให้ใช้ตัวแปรของหน้า admin
เพื่อให้เข้ากับธีมสว่างและมืด: `--text`, `--text-muted`, `--surface`, `--surface-2`, `--border`,
`--border-strong`, `--brand`, `--accent-soft`, `--danger`, `--ok`, `--warning-text`, `--info`,
`--focus`, `--radius`, `--radius-sm` ถ้าใช้ Tailwind CSS v4 ตัวแปรเหล่านี้จะเป็น class เช่น `bg-surface`, `text-muted`,
`rounded-ecms` ([Tailwind CSS](./admin-theme#tailwind-components))

### ความปลอดภัยและการ deploy {#security-and-deployment}

- admin module ทำงานด้วยสิทธิ์ของผู้ที่ login อยู่ ติดตั้งเฉพาะ plugin ที่เชื่อถือได้ เหมือน dependency อื่น ๆ
- Nuxt module และ `withEasyCMS()` ของ Next.js รวมไฟล์ module เข้าไปใน build ของ server ให้เอง
  (Next.js ตั้งแต่ 0.13.1) จึงโหลดได้ทั้งบน Vercel และ output แบบ standalone

## ขั้นต่อไป {#next-steps}

- [ชนิด field เพิ่มเติม](./field-types): เพิ่ม `type` ที่มีช่องกรอกของตัวเอง เช่น สำหรับ plugin ของคุณ
- [SEO](./seo): plugin SEO
- [REST API](./rest-api): endpoint อยู่ใน API อย่างไร

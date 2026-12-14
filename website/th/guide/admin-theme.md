# ธีมของหน้า admin

ปรับหน้า admin ให้เป็นแบรนด์ของคุณหรือของลูกค้าได้ ทั้งชื่อ โลโก้ สี ฟอนต์ favicon และ stylesheet
ของคุณเอง ตั้งทุกอย่างใน `easy-cms.config.ts` และใช้ได้เหมือนกันทั้ง Nuxt, Next.js และ standalone server
หน้าเข้าสู่ระบบก็ได้ธีมนี้ด้วย

```ts
admin: {
  brand: {
    name: 'Acme Coffee',
    logo: '/acme-logo.svg',
    color: '#b45309',
    favicon: '/favicon.svg',
    font: {
      family: 'IBM Plex Sans Thai',
      stylesheet: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;600&display=swap',
    },
  },
  css: ['./admin/theme.css'],
},
```

## ชื่อ โลโก้ และสี

`name` แสดงในเมนู หน้าเข้าสู่ระบบ และแท็บของเบราว์เซอร์ ส่วน `logo` (path บนเว็บของคุณ หรือ URL แบบ
`https://`) แสดงข้างชื่อ `color` คือสีหลักแบบ `#rrggbb` ระบบคำนวณเฉดสว่างและเข้มจากสีนี้ และตัวอักษร
บนสีนี้จะเปลี่ยนเป็นสีเข้มเมื่อสีขาวอ่านยาก ดู[ใส่แบรนด์ให้หน้า admin](./configuration#branding-the-admin)

## ฟอนต์ {#font}

`brand.font.family` อยู่หน้าฟอนต์ของ admin เอง ตัวอักษรที่ฟอนต์ของคุณไม่มี (เช่นภาษาไทย ในฟอนต์ที่ไม่มี
ภาษาไทย) จึงยังแสดงด้วยฟอนต์ของ admin

Content Security Policy ของหน้า admin โหลดฟอนต์ได้จาก origin ของ admin เองเท่านั้น ถ้าใช้ฟอนต์จากที่อื่น
ระบบจะเปิดให้เฉพาะ origin ที่คุณระบุ ไม่เปิดที่อื่น:

| ตัวเลือก | |
|---|---|
| `family` | ชื่อ `font-family` เช่น `'IBM Plex Sans Thai'` |
| `stylesheet` | ไฟล์ CSS ที่มีกฎ `@font-face`: URL แบบ `https://` หรือ path บนเว็บของคุณ origin ของไฟล์นี้จะถูกเพิ่มใน `style-src` |
| `origins` | ที่มาของไฟล์ฟอนต์ สำหรับ `font-src` เช่น `['https://fonts.bunny.net']` ถ้า stylesheet มาจาก Google Fonts ระบบเพิ่ม `https://fonts.gstatic.com` ให้เอง |

จาก Bunny Fonts ซึ่งส่งทั้ง CSS และไฟล์ฟอนต์จาก origin เดียว:

```ts
font: {
  family: 'Inter',
  stylesheet: 'https://fonts.bunny.net/css?family=inter:400,600',
  origins: ['https://fonts.bunny.net'],
},
```

ไฟล์ฟอนต์บนเว็บของคุณเองไม่ต้องแก้ CSP ไม่ต้องใส่ `stylesheet` ระบุแค่ `family` แล้วเขียนกฎ
`@font-face` ใน [`admin.css`](#admin-css) โดยใช้ path บนเว็บของคุณ:

```css
@font-face {
  font-family: "Brand Sans";
  src: url("/fonts/brand-sans.woff2") format("woff2");
  font-weight: 100 900;
}
```

ฟอนต์ของโค้ดคือ `--mono` ตั้งได้ใน `admin.css`

## Favicon {#favicon}

`brand.favicon` คือไอคอนบนแท็บของเบราว์เซอร์: path บนเว็บของคุณ หรือ URL แบบ `https://` เป็นไฟล์ SVG,
PNG หรือ ICO ก็ได้ ถ้าไม่ได้ตั้ง ระบบจะวาดไอคอนของ admin ด้วยสี `brand.color`

## Stylesheet ของคุณเอง: `admin.css` {#admin-css}

`admin.css` คือรายการ stylesheet ที่โหลดหลัง CSS ของ admin ในทุกหน้า รวมหน้าเข้าสู่ระบบ แต่ละรายการเป็น
path ของไฟล์จาก root ของโปรเจกต์ หรือ export ของแพ็กเกจ แบบเดียวกับ
[`admin.modules`](./plugins#admin-components) ใช้ URL ภายนอกไม่ได้ API เป็นคนส่งไฟล์
(`/api/cms/admin/ui/css/0.css`…) พร้อม ETag จึงไม่ต้องแก้ CSP ไฟล์ที่แก้ระหว่างที่ server รันอยู่จะแสดงผล
เมื่อโหลดหน้าครั้งถัดไป

plugin เพิ่ม stylesheet ได้เหมือนกัน ไฟล์ใน config ของคุณจะมาหลังของ plugin เสมอ สไตล์ของคุณจึงชนะ

```css
/* admin/theme.css */
:root {
  --radius: 6px;
  --radius-sm: 4px;
  --font: "Brand Sans", var(--font-base);
}

[data-ecms="sidebar"] {
  background: var(--surface-2);
}
```

## ส่วนที่เป็นสัญญา {#contract}

markup ของหน้า admin เปลี่ยนได้ในแต่ละ release แต่มีสองอย่างที่จะไม่เปลี่ยนโดยไม่แจ้งใน
[changelog](https://easycms.dev/changelog) คือ **ตัวแปร CSS** และ **จุดเกาะ `data-ecms`** ด้านล่าง
ให้เขียน `admin.css` จากสองอย่างนี้

::: warning selector อื่น
ชื่อ class ลำดับ element และ selector อื่นใช้ได้ แต่ไม่รับประกัน release ไหนก็อาจเปลี่ยน stylesheet ที่ใช้
selector เหล่านี้อาจต้องแก้หลังอัปเกรด
:::

### ตัวแปร CSS

| ตัวแปร | |
|---|---|
| `--brand` | สีหลัก (`brand.color`) เฉดของสีเน้นคำนวณจากสีนี้ |
| `--accent`, `--accent-ink`, `--accent-soft` | ปุ่มและลิงก์ ตัวอักษรสีเน้น และพื้นหลังสีเน้นแบบอ่อน |
| `--bg`, `--surface`, `--surface-2` | พื้นหลังหน้า การ์ดและแผง และพื้นผิวที่เรียบกว่า |
| `--text`, `--text-muted`, `--faint` | ตัวอักษร ตัวอักษรที่สำคัญน้อยกว่า และน้อยที่สุด |
| `--border`, `--border-strong`, `--focus` | เส้นขอบ เส้นขอบที่เข้มกว่า และกรอบ focus |
| `--danger`, `--danger-soft` | ข้อผิดพลาดและการลบ |
| `--ok`, `--success-soft` | สำเร็จ |
| `--info`, `--info-soft` | ข้อมูล |
| `--warning-text`, `--warning-soft` | คำเตือน |
| `--radius`, `--radius-sm` | มุมของการ์ดและ dialog และมุมของปุ่มและช่องกรอก |
| `--shadow`, `--shadow-sm` | เงาของ dialog และเมนู และเงาของสิ่งเล็ก ๆ |
| `--font`, `--font-base` | ฟอนต์ และฟอนต์ของ admin เอง (รวมภาษาไทย) สำหรับใส่ต่อท้ายฟอนต์ของคุณ |
| `--mono` | ฟอนต์ของโค้ด |

ตัวแปรอื่น เช่น `--kind-*` (ชนิดไฟล์), `--accent-hover` และ `--accent-text` เป็นของภายใน admin

### Dark mode

admin ตั้งสีของโหมดมืดไว้สองที่ คือเมื่อผู้ใช้เลือกโหมดมืดเอง และเมื่อผู้ใช้ตั้งให้ตามระบบที่เป็นโหมดมืด
ถ้าจะเปลี่ยนสีโหมดมืด ต้องเขียนทั้งสองที่:

```css
:root[data-theme="dark"] {
  --surface: #17171b;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --surface: #17171b;
  }
}
```

### จุดเกาะ `data-ecms`

| จุดเกาะ | |
|---|---|
| `[data-ecms="app"]` | หน้า admin ทั้งหมดหลังเข้าสู่ระบบ |
| `[data-ecms="topbar"]` | แถบด้านบนบนจอเล็ก |
| `[data-ecms="sidebar"]` | คอลัมน์เมนู |
| `[data-ecms="nav"]` | แผงของเมนู |
| `[data-ecms="main"]` | เนื้อหาของหน้า `data-ecms-view` บอกว่าเป็นหน้าไหน: `dashboard`, `list`, `create`, `edit`, `global`, `page` (หน้า admin ของคุณเอง) |
| `[data-ecms="page-header"]` | ส่วนหัวของ dashboard, รายการ, หน้าแก้ไข, global, ปฏิทิน และหน้า admin ของคุณเอง |
| `[data-ecms="edit-sidebar"]` | คอลัมน์ข้างของหน้าแก้ไขและ global |
| `[data-ecms="edit-header"]` | component ของคุณข้างปุ่มบันทึก (`admin.edit.header`) |
| `[data-ecms="edit-component"]` | ฟอร์มของคุณที่แทนฟอร์มของ admin (`admin.edit.component`) |
| `[data-ecms="join-field"]` | รายการเอกสารที่ชี้มาที่นี่ของ field `join` พร้อมปุ่ม |
| `[data-ecms="list-header"]` | component ของคุณเหนือรายการ (`admin.list.header`) |
| `[data-ecms="list-layout"]` | layout ของรายการที่แสดงแทนตาราง (`admin.list.layouts`) `data-layout` คือชื่อของ layout |
| `[data-ecms="auth"]` | หน้าเข้าสู่ระบบและหน้าอื่นก่อนเข้าสู่ระบบ `data-ecms-view`: `login`, `setup`, `forgot-password`, `reset-password`, `verify-email` |

```css
/* พื้นหลังที่เรียบกว่าหลังหน้ารายการ และเส้นใต้ส่วนหัวของหน้าแก้ไข */
[data-ecms="main"][data-ecms-view="list"] {
  background: var(--surface-2);
}
[data-ecms="main"][data-ecms-view="edit"] [data-ecms="page-header"] {
  border-bottom: 1px solid var(--border);
}
```

component ของคุณเองใส่ในส่วนหัวของหน้าแก้ไขและเหนือรายการได้:
[Admin components](./plugins#list-header)

## Tailwind CSS {#tailwind}

`admin.css` เป็นไฟล์ CSS ธรรมดา จึงใช้ stylesheet ที่ build ด้วย Tailwind ได้ แต่ markup ของ admin ไม่ใช่ของ
คุณ ใส่ class เองไม่ได้ ให้เขียนกฎด้วย `@apply` บนจุดเกาะแทน และอย่าใส่ preflight ของ Tailwind เพราะจะ
รีเซ็ตสไตล์ของ admin ทั้งหน้า:

```css
/* admin/theme.src.css, build เป็น admin/theme.css ด้วย Tailwind CLI */
@layer theme, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);

[data-ecms="page-header"] h1 {
  @apply tracking-tight;
}
```

ส่วนใหญ่ใช้ตัวแปร CSS จะง่ายกว่า การใช้ Tailwind ใน admin component ของคุณเอง (`easy-cms build:admin`)
อยู่ในแผน ([#549](https://github.com/maritonx/easy-cms/issues/549))

## ขั้นต่อไป {#next-steps}

- [ระบบจัดการ](./admin): เมนู รายการ หน้าแก้ไข และ dashboard
- [Plugins](./plugins#admin-components): component ของคุณเองในหน้า admin

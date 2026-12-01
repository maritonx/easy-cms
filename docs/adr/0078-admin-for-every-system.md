# ADR-0078: หน้า admin ที่เข้ากับทุกระบบ ไม่ใช่แค่ CMS

- **สถานะ:** Accepted
- **วันที่:** 2026-12-01
- **Issues:** #525, #526, #527, #528, #529 (milestone "Admin for every system")
- **เกี่ยวข้อง:** [ADR-0065](0065-code-first-application-engine.md) (application engine, ธีม), [ADR-0069](0069-typescript-backend-six-levels.md) (backend ที่มี admin ในตัว),
  [ADR-0072](0072-escape-hatches.md) (ทางหนี), [ADR-0030](0030-plugin-pages-and-dashboard.md) (หน้าและ dashboard ของ plugin),
  [ADR-0050](0050-admin-navigation-and-layouts.md) (เมนูและ layout), [ADR-0074](0074-studio.md) (Studio และ template)

## บริบท

- Easy CMS ทำระบบได้หลายแบบแล้ว (CRM, ร้านค้า, จองคิว, รับสมัครงาน ฯลฯ มี template ใน Studio สิบแบบ) แต่หน้า admin ของทุกระบบยังรู้สึกว่าเป็น CMS
  (ตกลงกัน 2026-12-01) จากสามจุด:
  - **คำบนหน้าจอ:** "Content", "Create new", "Publish" และ "Here is what is happening with your content." ฝังอยู่ใน `app/src/lib/i18n.ts`
    (ราว 1,500 key, `en` และ `th`) และ config เปลี่ยนไม่ได้ หัวข้อ "Content" บน dashboard ใช้ key `nav.collections`
    จึงไม่เปลี่ยนตามชื่อกลุ่มเมนูแม้จะเปลี่ยนชื่อกลุ่ม `content` แล้ว
  - **เมนู:** ทุกอย่างอยู่ใต้ "Content" เพราะ template ไม่ได้ใช้ `admin.nav`/`admin.group` ที่มีอยู่แล้ว และ Media อยู่ระดับบนเสมอ
    (`buildNav` ไม่สนใจ `admin.group` ของ media)
  - **Dashboard:** แสดงจำนวนเอกสาร ฉบับร่าง และ "แก้ไขล่าสุด" panel ในตัวซ่อนหรือเรียงใหม่ไม่ได้ (ADR-0030)
    widget ที่เพิ่มเอง (`admin.dashboard`) ต้องเขียนเป็น Web Component และอยู่ต่อท้ายเสมอ
- คนใช้หลักของระบบเหล่านี้คือพนักงานหน้างาน (sales, แอดมินร้าน, พนักงานต้อนรับ) ที่ทำงานซ้ำทั้งวันและต้องการ "งานของฉันวันนี้"
  รองลงมาคือผู้จัดการที่ดูภาพรวม
- ที่มีอยู่แล้ว:
  - `admin.brand` (ชื่อ โลโก้ สี), `admin.nav` (กลุ่มเมนู เปลี่ยนชื่อกลุ่มในตัวได้), `admin.group`/`order`/`icon`/`badge`
  - มุมมอง board, calendar, tree, `admin.views`, saved views และ actions
  - `admin.pages`, `admin.dashboard`, `admin.sidebar`, component ของ field และ cell, `easy-cms build:admin` และ `admin.enabled: false`
- คำว่า "Easy CMS" ยังหลุดออกมาแม้จะตั้ง `admin.brand.name` แล้ว:
  - `<title>` ใน `index.html` ก่อน JS โหลด
  - `<dt>Easy CMS</dt>` ในแผง System
  - ข้อความ `jobs.builtInLead`
- ไม่มีวิธีอ้างถึงผู้ใช้ที่ login หรือ "วันนี้" ใน `where` ของ config (`admin.views` เป็น JSON นิ่ง) และไม่มีการตั้งหน้าแรกหลัง login

## การตัดสินใจ

แนวทาง: **code-first เหมือนเดิม เพิ่มชิ้นส่วนให้ config ประกอบหน้า admin เอง และให้ template เป็นตัวอย่างการใช้**
- ไม่มี preset ที่ซ่อนพฤติกรรมไว้ (`admin.preset: 'crm'`) template คือ config ที่ copy ไปแก้ได้ทุกบรรทัด
- ของใหม่ทุกชิ้นเป็นค่าเริ่มต้นที่ override ได้ ทางหนีเดิมทั้งหมดของ ADR-0072 ยังอยู่

### 1. คำบนหน้าจอเป็นกลาง และเปลี่ยนได้

- **ค่าเริ่มต้นไม่พูดถึง content:**
  - หัวข้อของ tile บน dashboard ใช้ชื่อกลุ่มเมนูที่ collection นั้นอยู่จริง ("งานขาย", "การจอง") แทน `nav.collections`
  - ปุ่ม "Create new" ในหน้ารายการเป็น "New {singular}" ("New deal", "เพิ่มดีล")
  - ประโยคใต้คำทักทายไม่พูดถึง content (เช่น "Here is what is happening." / "สรุปสิ่งที่เกิดขึ้น")
  - `app.subtitle` "Content admin" และคำอื่นที่หมายถึงระบบโดยรวม ใช้คำกลาง ("Admin")
  - คำที่เป็นเรื่องของ feature จริง เช่น Publish และ Drafts คงไว้ เพราะแสดงเฉพาะ collection ที่เปิด drafts
- **`admin.messages` เป็นทางหนี:** override ข้อความใดก็ได้ตามภาษา

  ```ts
  admin: { messages: { th: { 'dashboard.subtitle': 'งานของทีมขายวันนี้' }, en: { … } } }
  ```

  - ชื่อ key อยู่นอก semver เหมือน `admin/ui/*` (ADR-0072): เอกสารบอกว่าอาจเปลี่ยนในรุ่นไหนก็ได้
  - core ตรวจแค่รูปแบบ (ภาษา `en`/`th` และค่าเป็น string) เพราะ key เป็นของแพ็กเกจ admin ซึ่ง core ไม่รู้จัก
    หน้าแอดมินข้าม key ที่ไม่มีและเตือนใน console ของเบราว์เซอร์
  - ข้อความและ `brand` มากับทั้ง shell (หน้า login) และ admin schema (Studio เปลี่ยน config โดยไม่โหลดหน้าใหม่)
  - ไม่เพิ่มภาษาที่สาม `AdminLocale` ยังเป็น `en` และ `th`
- **เก็บคำว่า "Easy CMS" ที่หลุดเมื่อตั้ง `brand.name`:**
  - server ใส่ชื่อแบรนด์ใน `<title>` ของ shell
  - ข้อความหน้า Jobs ใช้คำกลาง
  - แผง System แสดง "Version 1.57.3 (Easy CMS)" เพื่อให้แอดมินยังรู้ว่าระบบรันอะไรอยู่
- **Media ใช้ `admin.group` ได้** เหมือน collection อื่น เช่น ย้ายเข้า `'settings'` หรือ `false` เพื่อซ่อนจากเมนู
  การอัปโหลดผ่าน field ในฟอร์มยังใช้ได้ตามสิทธิ์เดิม

### 2. ตัวแทนค่าใน `where`

- ค่าที่เป็น string ตรงตัวเหล่านี้ server แทนให้ก่อน query:

  | | |
  |---|---|
  | `'$me'` | id ของผู้ใช้ที่ login (ไม่มีผู้ใช้: ไม่ตรงกับเอกสารใด) |
  | `'$now'` | เวลาตอนนี้ |
  | `'$today'`, `'$startOfWeek'`, `'$startOfMonth'` | เที่ยงคืนต้นวัน, ต้นสัปดาห์ (วันจันทร์) และต้นเดือน |

- ใช้ได้ใน `where` ของ dashboard widget, `admin.views` และ saved views ที่ผู้ใช้บันทึกจากหน้า admin
  (view แชร์ "ดีลของฉัน" ใบเดียว แต่ละคนเห็นของตัวเอง)
  และใน `where` ของ REST และ GraphQL ทุก request
- **เขตเวลา:** `config.timeZone` (เดียวกับ `jobs[].at`) ถ้าไม่ตั้งใช้ของ server "วันนี้" จึงเป็นวันเดียวกันสำหรับทุกคนในระบบ
  เอกสารแนะนำให้ตั้ง `timeZone` (บน serverless มักเป็น UTC)
- ค่าที่ตรงตัวกับชื่อเหล่านี้จึงค้นหาตรง ๆ ไม่ได้ (เช่น ข้อความ `$me` จริง ๆ) ให้ใช้ `like` แทน เอกสารบอกไว้
- `where` แบบฟังก์ชัน `({ user, now }) => …` ยังไม่ทำ (saved views เป็น JSON จึงใช้ฟังก์ชันไม่ได้)

### 3. Dashboard ที่จัดเองได้

- **widget แบบประกาศ** อยู่ใน `admin.dashboard` ร่วมกับ widget ที่เป็น component ได้:

  ```ts
  admin: {
    dashboard: [
      'attention',
      { type: 'stat', label: 'ดีลของฉันเดือนนี้', collection: 'deals',
        where: { owner: { equals: '$me' }, createdAt: { greater_than_equal: '$startOfMonth' } } },
      { type: 'stat', label: 'มูลค่า pipeline', collection: 'deals', sum: 'value',
        where: { stage: { not_in: ['won', 'lost'] } }, roles: ['manager'] },
      { type: 'list', label: 'คิววันนี้', collection: 'bookings',
        where: { start: { greater_than_equal: '$today' } }, sort: 'start', limit: 8 },
      'recent',
      { component: 'ecms-sales-chart', width: 'full' },
    ],
  }
  ```

  - `stat`: นับเอกสาร หรือ `sum`/`avg` ของ field ตัวเลข ตามสิทธิ์อ่านของผู้ใช้คนนั้น (sales ที่อ่านได้แค่ดีลของตัวเองเห็นยอดของตัวเอง เหมือนตัวเลขข้างเมนู)
    ผลรวมคำนวณในฐานข้อมูลผ่าน `aggregate` (method เสริมของ adapter) และ `cms.aggregate()`
  - `list`: เอกสารล่าสุดตาม `where`/`sort`/`limit` แสดงชื่อ (`useAsTitle`) และ field ใน `fields` ที่เลือก
  - คลิก widget แล้วไปหน้ารายการของ collection นั้นพร้อมตัวกรองเดียวกัน หรือตั้ง `href` เองได้
  - `width: 'half' | 'full'` และ `roles`/`access` เหมือน widget เดิม
  - chart ยังไม่ทำ ใช้ component ไปก่อน
- **panel ในตัวเป็นชิ้นที่มีชื่อ:** `'attention'`, `'collections'` (tile ของแต่ละกลุ่ม), `'drafts'`, `'recent'`, `'scheduled'` และ `'system'`
  - ไม่ตั้ง `admin.dashboard`: ได้หน้าเดิม
  - ตั้งเป็นรายการที่มีแต่ widget (แบบเดิม): ต่อท้ายหน้าเดิม เพื่อให้ config ที่ใช้อยู่ไม่เปลี่ยน
  - ตั้งรายการที่มีชื่อ panel ในตัวอย่างน้อยหนึ่งชิ้น: รายการนั้นคือ layout ทั้งหน้า
  - `'attention'` (webhook ล้ม, backup พัง ฯลฯ) แสดงให้แอดมินเห็นเสมอแม้ไม่ได้ใส่ในรายการ
- **แยกตาม role:** `roles` ได้ทุกรายการ รวมกล่องในตัว (`{ panel: 'recent', roles: ['manager'] }`) และ `access` ต่อ widget
  แต่ละ role จึงเห็นหน้าของตัวเองจาก config เดียว
  - เปลี่ยนจากแผนเดิม (#527): `admin.dashboard` ไม่เป็นฟังก์ชัน เพราะ plugin (ecommerce, form-builder) ต่อ widget ด้วยการกระจาย array
    ซึ่งจะพังถ้าเป็นฟังก์ชัน
- **`admin.home`:** หน้าแรกหลัง login เป็น path ใน admin หรือฟังก์ชัน `({ user }) => path`
  เช่น `'/collections/bookings?view=today'` ถ้าไม่ตั้งเป็น dashboard ส่วนเมนู Home ยังพาไป dashboard ได้เสมอ
- ตัวเลขและรายการของ widget คำนวณที่ server ผ่าน endpoint ของ admin ใน request เดียวสำหรับทั้งหน้า ตามสิทธิ์ของผู้ใช้

### 4. Template เป็นตัวพิสูจน์

- ปรับ template **CRM** และ **Booking** ใน Studio ก่อน เพราะต่างจาก CMS มากที่สุดคนละแบบ (pipeline และเวลา) ให้ใช้ทุกอย่างข้างบน:
  - กลุ่มเมนูตามงาน (การขาย, ลูกค้า, ตั้งค่า), `brand`, Media ย้ายเข้า Settings
  - dashboard ของ role ต่าง ๆ และ `admin.home`
  - CRM: "ดีลของฉัน", มูลค่า pipeline และหน้าแรกเป็นบอร์ด
  - Booking: "คิววันนี้" และหน้าแรกเป็นปฏิทิน
- แล้วจึงปรับ template ที่เหลือ และเขียน guide "สร้าง CRM" กับ "สร้างระบบจองคิว"
- template ยังอยู่ใน Studio ("Use in a project" เอาไปใช้ได้) ไม่เพิ่มเป็น template ของ `npm create easy-cms` ในรอบนี้

### ลำดับงาน

1. คำเป็นกลาง, `admin.messages`, "Easy CMS" ที่หลุด และ Media ใน `admin.group`
2. ตัวแทนค่าใน `where`
3. dashboard ที่จัดเองได้ และ `admin.home` (ต้องรอข้อ 2)
4. template CRM และ Booking
5. template ที่เหลือ และ guide

## ยังไม่ทำ

- chart widget, `where` แบบฟังก์ชัน และภาษาที่สามของ admin
- ธีม (font, `admin.css`, `data-ecms`), custom list view และ `admin.edit.component` ยังเป็นแผนของ ADR-0065 / ROADMAP M13
- template ของ `npm create easy-cms` สำหรับ CRM และ Booking
- จัด dashboard จากหน้า admin (ลากวาง) ไม่ทำ เพราะขัดกับ code-first

## ผลที่ตามมา

- คำเริ่มต้นเปลี่ยน: dashboard ของทุกโปรเจกต์ไม่มีคำว่า content และปุ่มสร้างในหน้ารายการเป็น "New {singular}"
  เทสและภาพหน้าจอที่อ้างข้อความเดิมต้องแก้ (changeset ระบุไว้)
- `where` ของ REST และ GraphQL รับ `$me`, `$today` ฯลฯ สำหรับ client ทุกตัว ค่าที่ตรงตัวกับชื่อเหล่านี้ค้นตรง ๆ ไม่ได้
- `admin.messages` ทำให้ชื่อ key ของ i18n ถูกอ้างจาก config แต่ไม่ผูกกับ semver
- config ที่ใช้ `admin.dashboard` แบบเดิม (มีแต่ widget) ได้หน้าเหมือนเดิม

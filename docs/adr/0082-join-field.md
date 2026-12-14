# ADR-0082: field `join` แสดงเอกสารที่ชี้กลับมาบนหน้าของเอกสาร

- **สถานะ:** Proposed
- **วันที่:** 2026-12-14
- **เกี่ยวข้อง:** [ADR-0065](0065-code-first-application-engine.md) (application engine, CRM template), [ADR-0075](0075-computed-fields.md) (field แบบ `virtual`),
  [ADR-0074](0074-studio.md) (Studio), [ADR-0037](0037-own-documents-and-field-permissions.md) (สิทธิ์ของ field)

## บริบท

- CRM template ([#542](https://github.com/maritonx/easy-cms/issues/542)) ต้องการกิจกรรม (โทร, ประชุม, โน้ต) ของดีลหรือผู้ติดต่อ
  เรียงจากใหม่สุด **บนหน้าของดีลหรือผู้ติดต่อนั้น**
- ระบบธุรกิจอื่นต้องการรูปเดียวกัน: รายการในคำสั่งซื้อ, งานในโปรเจกต์ และการจองของลูกค้า
  ข้อมูลเก็บอยู่ฝั่งลูก (ลูกมี relationship ชี้ไปหาแม่) แต่คนอยากเห็นจากฝั่งแม่
- สิ่งที่มีวันนี้ (origin/main, 1.64.4):
  - relationship ชี้ได้ทางเดียว (`to`, `hasMany`, หรือชี้ได้หลาย collection แบบ `{ relationTo, value }` ตาม #327)
  - ไม่มี field ที่แสดงเอกสารที่ชี้กลับมา และไม่มีรายการเอกสารที่เกี่ยวข้องบนหน้า Edit
  - ทางเดียวคือเขียน Web Component เอง (`admin.sidebar`, field `ui`, `admin.edit.component`) ผ่าน `admin.modules`
    แต่ template เป็น config ไฟล์เดียวที่ Studio รัน และ Studio ตัด `admin.modules` ทิ้ง (`studio/src/runtime/prepare.ts`)
  - หน้ารายการของ admin ยังไม่อ่านตัวกรองจาก URL (`ListView.vue` อ่านแค่ `q`, `sort`, `view`, `board`, `calendar` และอื่น ๆ)
- ทางที่ตัดทิ้ง:
  - **ให้ template ใช้หน้ารายการกรองเอง:** ไม่ตรงกับ "บนหน้าของมัน" และ dev ทุกคนต้องอธิบายให้ลูกค้าเอง
  - **เก็บกิจกรรมเป็น `array` บนดีล:** state `won` มี `lock: true` จึงบันทึกกิจกรรมหลังปิดดีลไม่ได้ และกิจกรรมของผู้ติดต่อต้องแยกเก็บอีกที่
- ตกลงกัน 2026-12-14 (grill milestone 13)

## การตัดสินใจ

- **field ใหม่ `join` ไม่เก็บข้อมูลเอง:**

  ```ts
  // collection deals
  { name: 'activities', type: 'join', collection: 'activities', on: 'deal', sort: '-createdAt', limit: 10 }
  ```

  - `collection`: collection ที่มีเอกสารชี้มา
  - `on`: ชื่อ relationship ใน `collection` นั้นที่ชี้มาที่ collection นี้
  - `sort`: ค่าเริ่มต้น `-createdAt`
  - `limit`: ค่าเริ่มต้น 10, สูงสุด 100
  - ไม่มี column และไม่มี migration
- **ข้อจำกัดของรุ่นแรก (validate-config ตรวจตอน boot):**
  - ประกาศได้เฉพาะ field ระดับบนของ collection ไม่ได้อยู่ใน `group`, `array` หรือ `blocks` และใช้กับ global ไม่ได้ (global ไม่มีเอกสารให้ชี้กลับมา)
  - `on` ต้องเป็น relationship ระดับบนของ `collection` ที่ `to` เป็น **collection นี้ collection เดียว** จะเป็น single หรือ `hasMany` ก็ได้
    ถ้าเป็น relationship ที่ชี้ได้หลาย collection หรือเป็น localized จะเป็น error
  - `sort` ต้องเป็น field ที่ sort ได้ของ `collection`
- **อ่านได้เฉพาะเอกสารเดียว:**
  - `findById` และ `GET <api>/<collection>/<id>` ที่ depth ≥ 1 (ค่าเริ่มต้นคือ 1) จะเติมค่าเป็น `{ docs, hasNextPage, totalDocs }`
  - `find`, หน้ารายการ และ depth 0 ไม่เติม (field ไม่มีอยู่ในผลลัพธ์): ถ้าเติมทุกแถว หน้ารายการ 50 แถวจะ query เพิ่มอีก 50 ครั้งต่อ field
  - `docs` เป็นเอกสารที่ depth 0 (relationship ของมันเป็น id) เพื่อจำกัดค่าใช้จ่ายของการอ่านหนึ่งครั้ง
  - หน้าถัดไปไม่ได้มาจาก field นี้ ใช้ `find(collection, { where: { [on]: { equals: id } } })` หรือปุ่ม "ดูทั้งหมด" ใน admin
- **สิทธิ์:**
  - ใช้ query เดียวกับ `find` ของ `collection` ปลายทางในนามผู้อ่านคนเดิม: สิทธิ์ `read` (ทั้ง `true`/`false` และ `where`), สิทธิ์อ่านของแต่ละ field และ `draft` ตามคำขอเดิม
  - **`totalDocs` นับหลังกรองตามสิทธิ์แล้ว:** คนที่อ่านกิจกรรมไม่ได้จะได้ `{ docs: [], hasNextPage: false, totalDocs: 0 }`
    และไม่รู้ว่ามีกิจกรรมที่ตัวเองไม่เห็นกี่รายการ
  - `access.read` ของ field `join` เองใช้ได้เหมือน field อื่น ถ้าไม่ผ่าน field จะไม่อยู่ในผลลัพธ์
- **เขียนไม่ได้ กรองไม่ได้:**
  - ค่าที่ส่งมากับ `create` หรือ `update` ถูกตัดทิ้งเหมือน field `ui`
  - ถ้าใช้ใน `where` หรือ `sort` จะได้ `QueryError` แบบเดียวกับ computed field แบบ `virtual` (ADR-0075)
- **หน้า Edit ของ admin:**
  - แสดงเป็นส่วนหนึ่งของฟอร์มตามตำแหน่งที่ประกาศ (วางใน layout และ tab ได้เหมือน field อื่น) เป็นรายการอ่านอย่างเดียว
    แต่ละแถวแสดง `useAsTitle` ของปลายทางและวันที่สร้าง คลิกแล้วเปิดเอกสารนั้น
  - **ปุ่ม "เพิ่ม":** เปิด drawer สร้างเอกสารใน `collection` โดยกรอก `on` ให้เป็นเอกสารนี้ บันทึกแล้วรายการโหลดใหม่
    กรอกให้แค่ `on` (template ที่อยากเติม field อื่นใช้ hook ของ `collection` ปลายทาง)
    แสดงเฉพาะเมื่อผู้ใช้มีสิทธิ์ `create` ใน `collection`
  - **ปุ่ม "ดูทั้งหมด"** (เมื่อ `hasNextPage`): เปิดหน้ารายการของ `collection` ที่ `?where[<on>][equals]=<id>`
  - บนหน้าสร้างเอกสาร (ยังไม่มี id) แสดงข้อความว่าบันทึกก่อนจึงจะเพิ่มได้
  - `admin.edit.component` (ADR-0065) ได้รับค่านี้ใน `doc` แบบอ่านอย่างเดียว ถ้าส่ง `set-field` มาที่ field นี้จะถูกเมิน
- **หน้ารายการอ่านตัวกรองจาก URL:**
  - `where` ใน query string ใช้รูปแบบวงเล็บแบบเดียวกับ REST (`where[deal][equals]=12`)
  - แสดงเป็นตัวกรองที่ลบได้เหมือนตัวกรองที่ผู้ใช้เลือกเอง
  - ใช้ได้กับทุกลิงก์ ไม่ใช่เฉพาะ `join` และตรวจด้วยสิทธิ์การกรองเดิม (field ที่อ่านไม่ได้ก็กรองไม่ได้)
- **type ที่ generate:** มีเป็น property ไม่บังคับ `{ docs: Activity[]; hasNextPage: boolean; totalDocs: number }`
  เพราะเติมเฉพาะบางการอ่าน
- **ยังไม่ทำในรุ่นแรก:**
  - GraphQL และ MCP (field ไม่อยู่ใน schema ทั้งสอง)
  - relationship ที่ชี้ได้หลาย collection, `join` ใน `group` หรือ `array`, และการขอหน้าถัดไปผ่าน field
  - การเติมใน `find` เมื่อขอเอง (เช่น `joins: { activities: true }`)
  - เพิ่มได้ทีหลังโดยไม่ breaking เพราะเป็น option ใหม่ทั้งหมด

## ผลที่ตามมา

- ✅ template ที่เป็น config ล้วน (Studio, `npm create easy-cms --template`) แสดงข้อมูลแม่ลูกบนหน้าเดียวได้
- ✅ ไม่ต้อง migrate เพราะไม่มี column
- ✅ ลิงก์ไปหน้ารายการแบบกรองไว้ใช้ได้ทุกที่ (dashboard, ลิงก์ในอีเมล, action ที่คืน `open`)
- ⚠️ `join` เป็น type ใหม่ใน `FIELD_TYPES` ทุก `switch` ที่ไล่ type ของ field (core, adapter, admin, plugin, Studio) ต้องรู้จักมัน
  ส่วนใหญ่ให้ข้ามแบบ field `ui`
- ⚠️ การอ่านเอกสารเดียวที่มี `join` จะมี query เพิ่มหนึ่งครั้งต่อ field และ index ของ `on` ช่วยให้เร็ว
  docs จะแนะนำให้ตั้ง `index: true` บน relationship ที่เป็น `on`
- ⚠️ field `join`, รูปของค่า และ `?where[...]` ของหน้ารายการกลายเป็นสัญญาตามนโยบายเวอร์ชัน
- ส่งงานใน PR เดียว (core + admin + docs EN/TH) ก่อน CRM template (#542)

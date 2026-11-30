# ADR-0075: Computed fields: ค่าที่คำนวณจาก field อื่นในเอกสารเดียวกัน

- **สถานะ:** Accepted
- **วันที่:** 2026-11-30
- **เกี่ยวข้อง:** [ADR-0069](0069-typescript-backend-six-levels.md) (ระดับ 4 Business engine), [ADR-0004](0004-code-first-content-model.md) (code-first),
  [ADR-0058](0058-slow-paths-at-1m.md) (copy ค่าไปไว้ใน field ที่มี index), [ADR-0072](0072-escape-hatches.md) (data migration),
  [ADR-0076](0076-state-machine.md), [ADR-0077](0077-task-queue-and-durable-workflows.md)

## บริบท

- ระบบธุรกิจมีค่าที่ได้จาก field อื่น เช่น ราคาสุทธิ = ราคา − ส่วนลด + ภาษี + ค่าส่ง หรือยอดรวมของรายการย่อยในใบเสนอราคา
  (`directions/images/5 - business logic engine`, ตกลงกัน 2026-11-30)
- วันนี้ dev เขียนเอง: recipe "Keep a derived field up to date" ใช้ `beforeChange` (ต้องจำให้ครบทั้งตอนสร้างและแก้)
  และ "Add a computed value to what is read" ใช้ `afterRead` ของ collection (ค่าไม่ถูกเก็บ ค้นหาไม่ได้)
- ไม่มี hook ระดับ field และหน้า admin ไม่มี form state ที่ใช้จากภายนอกได้ ผู้ใช้จึงเห็นยอดใหม่ต่อเมื่อกด Save แล้วเท่านั้น
- admin เป็น Vue SPA ที่ build ไว้ก่อน (ADR-0002) ฟังก์ชันใน config อยู่ฝั่ง server เท่านั้น

## การตัดสินใจ

- **`computed` เป็น option ของ field:**

  ```ts
  { name: 'total', type: 'number',
    computed: {
      mode: 'stored',
      deps: ['items', 'discount', 'shipping'],
      compute: ({ data }) => sum(data.items, (i) => i.price * i.qty) - data.discount + data.shipping,
    } }
  ```

  - `compute({ data, siblingData, originalDoc, user, cms })` คืนค่าตาม type ของ field (sync หรือ async)
  - ใน array หรือ block ใช้ `siblingData` เพื่อคำนวณระดับแถว (เช่น `lineTotal` ของแต่ละรายการ)
- **สองโหมด:**
  - `stored` (materialized): คำนวณใหม่ทุกครั้งที่บันทึก แล้วเขียนลงคอลัมน์จริง จึง filter, sort และ index ได้
    (ตอนทำจริงเลือกคำนวณทุกครั้ง ไม่ใช่เฉพาะเมื่อ `deps` เปลี่ยน: ถูกต้องเสมอแม้สูตรเปลี่ยน และไม่ต้องเทียบค่าในแถวที่ย้ายตำแหน่ง)
    เป็นทางที่ ADR-0058 แนะนำอยู่แล้ว (copy ค่าไปไว้ใน field ระดับบนที่มี index) แต่ไม่ต้องเขียน hook เอง
  - `virtual`: คำนวณตอนอ่าน ไม่มีคอลัมน์ ถ้าใช้ใน `where` หรือ `sort` จะได้ error ที่บอกให้เปลี่ยนเป็น `stored`
    (ตรวจตอน boot สำหรับ `admin.views`, `list.sort`, `badge` และตอน query สำหรับคำขอจาก API)
- **`deps` ต้องประกาศเอง ไม่ track อัตโนมัติ:**
  - เป็นชื่อ field ที่อยู่ข้างๆ (ในเอกสาร ใน group หรือในแถว) ตรวจตอน boot: ชื่อที่ไม่มีอยู่จริงเป็น ConfigError
    (type ของ `Field` ไม่รู้จัก field ข้างๆ จึงตรวจตอน compile ไม่ได้)
  - ใช้บอก server ว่าต้องคำนวณใหม่เมื่อไหร่ และบอก admin ว่าต้องขอ preview เมื่อไหร่
  - การ track อัตโนมัติ (proxy) ทำให้ไม่รู้ล่วงหน้าว่าขึ้นกับอะไร และพังเงียบเมื่อมีเงื่อนไขในโค้ด
- **คำนวณภายในเอกสารเดียวเท่านั้น:** `deps` ชี้ได้แค่ field ของเอกสารเดียวกัน (รวม array และ block)
  - rollup ข้าม collection (เช่น ยอดรวมของออเดอร์ทั้งหมดของลูกค้า) ไม่อยู่ในรอบนี้ เพราะต้องมีกราฟ dependency และ invalidation ข้ามตาราง
    ทำได้ด้วย `afterChange` + outbox หรือ workflow (ADR-0077) ระหว่างนี้
- **computed เป็นของระบบ:**
  - หน้า admin แสดงเป็น readOnly เสมอ
  - ค่าที่ส่งมาจาก REST, GraphQL หรือ Local API ถูกตัดทิ้ง (ไม่ error) เพื่อให้ส่งเอกสารที่อ่านมากลับไปได้
  - ลำดับใน pipeline การบันทึก: หลัง `beforeValidate` และก่อน `beforeChange` hook ของ collection จึงเห็นค่าที่คำนวณแล้ว
  - computed หลายตัวที่ขึ้นต่อกันคำนวณตามลำดับ dependency และถ้า deps วนเป็นวงจะได้ error ตอน boot
- **ค่าสดในหน้า admin คำนวณที่ server:**
  - เมื่อ field ใน `deps` เปลี่ยน admin รอ 300ms แล้วส่งค่าในฟอร์มไปที่ `POST <api>/<collection>/compute` (หรือ `/globals/<slug>/compute`)
  - server รัน `compute` ตัวเดียวกับตอนบันทึก แล้วคืนเฉพาะค่าของ computed ไม่บันทึกอะไร และใช้สิทธิ์ `update` (หรือ `create`) ของผู้ใช้
  - ค่าบนหน้าจอกับค่าที่บันทึกจึงตรงกันเสมอ ไม่มีโค้ดสองชุด
  - ไม่ทำภาษา expression ที่รันได้สองฝั่ง และไม่ bundle ฟังก์ชันลงใน admin
- **Backfill เมื่อเพิ่มหรือแก้สูตร `stored`:**
  - คำสั่ง `easy-cms recompute <collection>` (และ `cms.recompute()`) คำนวณ stored computed ทุกตัวของทุกเอกสารใหม่ทีละ batch ตาม id
    เขียนเฉพาะที่เปลี่ยน (CAS บน `updatedAt` จึงไม่ทับการบันทึกที่เกิดระหว่างนั้น) ไม่รัน hook และไม่แตะ `updatedAt`
    ถ้าหยุดกลางทางรันต่อได้ด้วย `--after <id>`
  - `easy-cms migrate:create` เจอ migration ที่เพิ่มคอลัมน์ของ stored computed จะบอกให้รัน `recompute` หลัง `migrate`
    (เปลี่ยนจากแผนเดิมที่จะสร้าง data step ให้: data step ได้แค่ `tx.sql` จึงรันสูตร TypeScript ไม่ได้)
- **ทุก adapter:** ใช้ `@easy-cms/drizzle` ร่วมกัน ไม่มีโค้ดเฉพาะ adapter (virtual ไม่มีคอลัมน์ใน schema)
- **field ที่ localized:** computed ตั้ง `localized` ไม่ได้ ถ้า `deps` เป็น field ที่ localized ตอนบันทึก `compute` จะได้ค่าแบบ `{ [locale]: value }`
- **REST:** `POST <api>/<collection>/compute` คืน `{ doc }` ใช้ทางเดียวกับ live preview (`cms.compute` = `preview` ที่ depth 0)

## ยังไม่ทำ

- rollup ข้าม collection และ dependency ผ่าน relationship
- computed column ของฐานข้อมูล (`GENERATED ALWAYS AS`): สูตรเป็น TypeScript และแต่ละฐานเขียนต่างกัน
- hook ระดับ field ทั่วไป (`hooks.beforeChange` ของ field)

## ผลที่ตามมา

- ✅ ไม่ต้องเขียน hook คำนวณเองทั้งตอนสร้างและแก้ และ filter หรือ sort ด้วยค่าที่คำนวณแล้วได้ใน SQL
- ✅ ผู้ใช้เห็นยอดใหม่ทันทีที่พิมพ์ โดยใช้โค้ดชุดเดียวกับ server
- ⚠️ ค่าสดต้องคุยกับ server ทุกครั้ง: ถ้า network ช้า ค่าจะตามช้า (แสดงสถานะกำลังคำนวณ) และใช้ใน Studio แบบ offline ได้เพราะ core รันในหน้าอยู่แล้ว
- ⚠️ แก้สูตร `stored` แล้วต้องรัน `recompute` เอง เอกสารและ log ตอน boot ต้องเตือน (เก็บ hash ของสูตรไม่ได้ จึงเตือนเมื่อ `deps` เปลี่ยนเท่านั้น)
- ⚠️ `compute` ที่ช้าทำให้การบันทึกและค่าสดช้า: ควรคำนวณจากข้อมูลในเอกสารเท่านั้น ไม่เรียกบริการภายนอก (เอกสารบอก)

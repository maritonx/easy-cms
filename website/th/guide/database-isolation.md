# แยกฐานข้อมูลจากแอป {#database-isolation}

::: info หน้านี้สอนอะไร
เลือกว่าจะแยก Easy CMS ออกจากข้อมูลของแอปบน Postgres แค่ไหน ตั้งแต่ใช้ฐานข้อมูลร่วมกันไปจนถึงแยก server
และวิธีตั้ง schema ของ CMS เอง

**ควรอ่านก่อน:** [ฐานข้อมูล](./databases)
:::

โดยปกติ Easy CMS สร้างตารางของตัวเอง (ขึ้นต้นด้วย `ecms_` ทั้งหมด) ในฐานข้อมูลของแอปคุณ ซึ่งง่ายและเหมาะกับเว็บส่วนใหญ่
แต่องค์กรมักต้องการแยก CMS ออกจากข้อมูลธุรกิจ เพื่อไม่ให้ role ของ CMS อ่านตารางลูกค้าได้ และไม่ให้ CMS ที่ทำงานหนักทำให้แอปช้า
เลือกระดับได้ด้วย config และการตั้งค่าฐานข้อมูลอย่างเดียว ไม่ต้องแก้โค้ด

| ระดับ | ข้อมูลของ CMS อยู่ที่ไหน | วิธี |
|---|---|---|
| **L0** ใช้ร่วมกัน | ฐานข้อมูลและ schema เดียวกับแอป แยกด้วย `tablePrefix` | ค่าเริ่มต้น |
| **L1** แยก schema | ฐานข้อมูลของแอป แต่มี schema และ role ของตัวเอง | [ตัวเลือก `schema`](#a-schema-of-its-own-l1) |
| **L2** แยกฐานข้อมูล | ฐานข้อมูลอื่นบน server เดียวกัน | `url` ของตัวเอง |
| **L3** แยก server | Postgres อีกเครื่อง | `url` ของตัวเอง |

## เลือกระดับไหน {#which-level}

- **L0** เมื่อคนดูแล CMS กับแอปเป็นทีมเดียวกัน
- **L1 ขึ้นไป** เมื่อ CMS ควรเข้าถึงได้แค่ตารางของตัวเอง: role ของ CMS อ่านข้อมูลธุรกิจไม่ได้แม้มีอะไรผิดพลาดใน CMS
  และ migration ของ CMS แตะตารางของแอปไม่ได้
- **L3** เมื่อ CMS ต้องไม่กระทบ performance ของแอป ระดับ L0 ถึง L2 ใช้ CPU, memory, disk และ lock ของ server ร่วมกัน
  การ import ข้อมูลจำนวนมากหรือ backup ฝั่ง CMS จึงทำให้แอปช้าลงด้วย

pool ที่แยกกันแยกได้แค่ connection Easy CMS เปิด pool ของตัวเองเสมอ (`max` ค่าเริ่มต้น 10) และไม่ใช้ pool ร่วมกับแอป
แต่ทั้งคู่ยังใช้ทรัพยากรของ server เดียวกัน

ไม่มีระดับไหนแทนการเขียน query ที่ปลอดภัยได้ Easy CMS ใช้ query แบบ parameter ทุกที่ การแยกช่วยจำกัดความเสียหายเมื่อมีอะไรผิดพลาด

## Schema ของตัวเอง (L1) {#a-schema-of-its-own-l1}

ใช้ superuser หรือเจ้าของฐานข้อมูล สร้าง role และ schema ที่ role นั้นเป็นเจ้าของ:

```sql
CREATE ROLE cms LOGIN PASSWORD '…';
CREATE SCHEMA easy_cms AUTHORIZATION cms;
```

แล้วต่อด้วย role นั้นและระบุ schema:

```ts
db: postgres({
  url: 'postgres://cms:…@db.example.com:5432/app',
  schema: 'easy_cms',
})
```

ทุก query ระบุชื่อ schema (`"easy_cms"."ecms_posts"`) จึงไม่ขึ้นกับการตั้งค่าของ role และใช้หลัง pooler ได้
`easy-cms migrate` สร้าง schema ให้ถ้ายังไม่มีและ role มีสิทธิ์สร้าง และบอกว่าทำงานใน schema ไหน

- **ไฟล์ migration** ไม่มีชื่อ schema `migrate` เป็นคนรันไฟล์ใน schema นั้น ไฟล์ชุดเดียวกันจึงใช้กับ schema อื่นหรือไม่มี
  schema ก็ได้ และไฟล์เดิมที่มีอยู่ไม่ต้องแก้
- **SQL ที่เขียนเอง** ใน [`cms.sql`](./local-api#raw-sql) ต้องระบุ schema เอง: `easy_cms.ecms_posts` ส่วนใน migration
  รวมถึงขั้นย้ายข้อมูล ไม่ต้องระบุ
- **ถ้าไม่ใช้ตัวเลือกนี้** ตารางจะไปอยู่ตาม `search_path` ของ role: `ALTER ROLE cms SET search_path = easy_cms`
  ให้ผลเหมือนกัน แต่ role ที่ลืมตั้งจะสร้างตารางใน `public` หรือได้ error "permission denied for schema public"
  ตั้งแต่ Postgres 15 ระบบที่ตั้งแบบนี้ไว้แล้วเพิ่ม `schema: 'easy_cms'` ได้ทุกเมื่อโดยไม่ต้องย้ายอะไร
- **แอปอ่านเนื้อหาของ CMS** ให้อ่านผ่าน [Local API](./local-api) หรือ [REST](./rest-api) ซึ่งใช้ access rule ซ่อน draft
  และเติมค่าแปลให้ ส่วน SQL บนตารางเห็นทุกแถวรวมถึง draft และทุกคอลัมน์

  ถ้าแอปจำเป็นต้องใช้ SQL ให้สิทธิ์เฉพาะตารางเนื้อหาที่อ่านทีละตาราง:

  ```sql
  GRANT USAGE ON SCHEMA easy_cms TO app;
  GRANT SELECT ON easy_cms.ecms_posts, easy_cms.ecms_categories TO app;
  ```

  อย่าใช้ `ALL TABLES IN SCHEMA` หรือ `ALTER DEFAULT PRIVILEGES` เพราะจะรวม `ecms_users` (hash ของรหัสผ่าน)
  `ecms_sessions` ตารางของ API key และทุกตารางที่ migration เพิ่มทีหลังด้วย อ้างถึงตารางเป็น `easy_cms.ecms_posts`
  หรือเพิ่ม schema นี้ใน `search_path` ของ role ของแอป

ถ้าใช้ [`index: 'trigram'`](./databases#search-with-like) role นี้สร้าง extension `pg_trgm` เองไม่ได้
ให้เจ้าของฐานข้อมูลสร้างไว้หนึ่งครั้ง:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA easy_cms;
```

ถ้าใช้ตัวเลือก `schema` extension จะอยู่ใน schema อื่นอยู่แล้วก็ได้ ถ้าไม่ใช้ role จะหาเจอเฉพาะใน `search_path` ของตัวเอง

## Role ที่อ่านและเขียนข้อมูลได้อย่างเดียว {#a-role-that-only-reads-and-writes-data}

บน production แอปไม่แก้โครงสร้างตารางเอง คำสั่ง `easy-cms migrate` เป็นคนแก้ แอปจึงต่อด้วย role ที่อ่านเขียนแถวได้
แต่สร้าง แก้ หรือลบตารางไม่ได้ ถ้ามีอะไรผิดพลาดในแอป โครงสร้างของฐานข้อมูลก็ยังอยู่เหมือนเดิม

เก็บ `cms` ซึ่งเป็นเจ้าของ schema ไว้รัน migration แล้วเพิ่ม role สำหรับแอป:

```sql
-- as a superuser, or the database owner
CREATE ROLE cms_app LOGIN PASSWORD '…';
GRANT USAGE ON SCHEMA easy_cms TO cms_app;

-- ตารางที่มีอยู่ตอนนี้
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA easy_cms TO cms_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA easy_cms TO cms_app;

-- ตารางที่ migration รอบหลังเพิ่ม
ALTER DEFAULT PRIVILEGES FOR ROLE cms IN SCHEMA easy_cms
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cms_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cms IN SCHEMA easy_cms
  GRANT USAGE ON SEQUENCES TO cms_app;
```

ถ้าไม่ใช้ตัวเลือก `schema` ให้รัน `ALTER ROLE cms_app SET search_path = easy_cms` ด้วย

อย่าข้าม `ALTER DEFAULT PRIVILEGES` เพราะถ้าไม่มี migration ครั้งถัดไปที่เพิ่มตารางจะทำให้แอปไม่มีสิทธิ์ใช้ตารางนั้น
คำสั่งนี้มีผลกับตารางที่ role ที่ระบุเป็นคนสร้างเท่านั้น จึงต้องรัน migration ด้วย role นั้นเสมอ

`DATABASE_URL` ของแอปใช้ `cms_app` ส่วนตอน deploy ให้รัน migration ด้วย connection string ของเจ้าของ ก่อนเริ่มเวอร์ชันใหม่:

```sh
DATABASE_URL="$DATABASE_OWNER_URL" npx easy-cms migrate
```

ใช้ได้เมื่อ config อ่านค่าจาก `DATABASE_URL` ตัวแปรที่ตั้งในคำสั่งมาก่อนค่าใน `.env` อย่าใส่ connection string ของเจ้าของไว้ใน
environment ของแอป เพราะถ้าแอปรู้ค่านี้ การแยก role ก็ไม่ช่วยอะไร

- **`permission denied` จาก `easy-cms migrate`** แปลว่ารันด้วย role ของแอป
- **ตอนพัฒนา** ระบบปรับ schema ให้ตอนเริ่ม จึงต้องใช้ role เจ้าของ
- **`easy-cms copy`** เข้าฐานข้อมูลนี้ตั้งค่า sequence ของ id ด้วย ให้รันด้วย role เจ้าของ

## ย้ายระบบที่ติดตั้งแล้วไป L1 {#moving-an-existing-install-to-l1}

`easy-cms migrate:schema` ย้ายตารางจาก `public` ไป `schema` ใน config ใช้เวลาสั้นมากไม่ว่าตารางจะใหญ่แค่ไหน
และเว็บทำงานต่อได้ถ้าแอปที่รันอยู่หาตารางเจอทั้งสองที่ [backup](./backups) ก่อนเสมอ ใน SQL ด้านล่าง `cms` คือ role
ที่แอปใช้ต่ออยู่ตอนนี้

**1. ให้แอปที่รันอยู่หา schema ใหม่เจอ** แล้ว restart แอปเพื่อให้ connection ใช้ค่าใหม่ (ถ้าอยู่หลัง PgBouncer ให้สั่ง
`RECONNECT` ที่นั่นด้วย):

```sql
CREATE SCHEMA easy_cms AUTHORIZATION cms;
ALTER ROLE cms SET search_path = easy_cms, public;
```

ถ้าแอปต่อด้วย [role ที่อ่านและเขียนข้อมูลได้อย่างเดียว](#a-role-that-only-reads-and-writes-data) ให้ schema เป็นของ role
ที่เป็นเจ้าของตาราง ส่วน role ของแอปต้องได้ `search_path`, `GRANT USAGE ON SCHEMA easy_cms` และ
`ALTER DEFAULT PRIVILEGES` สำหรับ schema ใหม่ สิทธิ์บนตารางเดิมย้ายตามตารางไปเอง

**2. ย้ายตาราง** ด้วย role ที่เป็นเจ้าของตาราง จากโค้ดที่ config มี `schema: 'easy_cms'` แล้ว:

```bash [pm]
npx easy-cms migrate:schema
```

คำสั่งนี้แสดงรายชื่อตาราง เตือนถ้ามี role ที่จะหาตารางไม่เจอ (ข้ามขั้นที่ 1) แล้วถามก่อนย้าย (ใช้ `--yes` ใน CI)
ทุกตารางย้ายใน transaction เดียว ถ้าไม่สำเร็จจะไม่ย้ายเลย ถ้ามี query ยาวใช้ตารางค้างไว้เกินห้าวินาทีคำสั่งจะเลิก แล้วค่อยรันใหม่
ตารางของคุณเองอยู่ที่เดิม รวมถึงตารางที่ขึ้นต้นด้วย `ecms_` ซึ่งคำสั่งจะแสดงชื่อให้เห็น

**3. deploy config ที่มี `schema`** ถ้าต้องย้อนกลับไปใช้ config เดิมก็ยังทำงานได้ตราบที่ role ยังมี `search_path`
หลังจากนั้นจะเอาออกด้วย `ALTER ROLE cms RESET search_path` ก็ได้

ถ้ายังไม่ได้ทำขั้นที่ 2 config ใหม่จะไม่ยอมเริ่มระบบ และ `easy-cms migrate` จะหยุดพร้อมบอกว่าตารางยังอยู่ใน `public`
จึงไม่มีทางได้ตารางเปล่าชุดใหม่ซ้อนขึ้นมา

เจ้าของตารางยังเป็น role เดิม ถ้าต้องการให้เป็นของ role ใหม่ด้วย ให้หยุดแอปแล้วรันด้วย superuser จากนั้นชี้ `url` ไปที่ role ใหม่:

```sql
CREATE ROLE cms LOGIN PASSWORD '…';
ALTER SCHEMA easy_cms OWNER TO cms;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'easy_cms'
  LOOP
    EXECUTE format('ALTER TABLE easy_cms.%I OWNER TO cms', t);
  END LOOP;
END $$;
```

## ระดับ L2 และ L3 {#levels-l2-and-l3}

ให้ CMS มี `url` ของตัวเอง: ฐานข้อมูลอื่น (`CREATE DATABASE cms OWNER cms`) หรือ server อื่น ไม่ต้องเปลี่ยนอะไรอีก
Easy CMS ไม่ join ตารางของตัวเองกับของแอป แอปจึงอ่านเนื้อหาผ่าน [Local API](./local-api) หรือ [REST](./rest-api) ไม่ใช่ SQL

`search_path` ของ role ตามไปทุกฐานข้อมูล ถ้า L2 ใช้ role `cms` เดิมจาก L1 ฐานข้อมูลใหม่จะไม่มี schema `easy_cms` และ
`migrate` จะหยุดที่ "no schema has been selected to create in" ให้ L2 มี role ของตัวเอง หรือตั้ง path เฉพาะฐานข้อมูลนั้น:

```sql
ALTER ROLE cms IN DATABASE cms SET search_path = public;
```

ถ้าอยู่บน server เดียวกัน ให้ `REVOKE CONNECT ON DATABASE app FROM PUBLIC` ด้วย role ของ CMS จะได้ต่อเข้าฐานข้อมูลของแอปไม่ได้

บน SQLite ไฟล์แยกก็คือฐานข้อมูลแยกอยู่แล้ว

## ขั้นต่อไป {#next-steps}

- [ฐานข้อมูล](./databases#connections): ขนาด pool, pooler และ serverless
- [Migration และการ deploy](./deployment): รัน migration บน production
- [สถาปัตยกรรมสำหรับ production](./deploy/production): หลาย instance บนฐานข้อมูลเดียว

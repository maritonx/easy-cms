# Easy CMS — ผลทบทวนความปลอดภัยเทียบกับ OWASP ASVS 5.0 ระดับ 2

- **Issue:** [#170](https://github.com/maritonx/easy-cms/issues/170) (milestone 6 · Security & identity) แทน[ฉบับระดับ 1](asvs-l1.md)
- **วันที่ตรวจ:** 2026-12-23 · **โค้ดที่ตรวจ:** `main` ที่ `1c8092fd` (หลัง 1.68.0)
- **มาตรฐาน:** [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0) ทุกข้อของระดับ 1 (70 ข้อ) และระดับ 2 (183 ข้อ) เลขข้อมาจากไฟล์ทางการ
- **วิธีตรวจ:** ทบทวนด้วยตัวเองโดยอ่านโค้ดทีละข้อ ข้อที่ร้ายแรงทดลองกับโค้ดจริงก่อนแก้ และมีเทสต์หลังแก้
  **ไม่ใช่ pentest ไม่ใช่การตรวจจากภายนอก และไม่ใช่ใบรับรองว่าผ่านระดับ 2**
- **พบช่องโหว่:** แจ้งตาม [SECURITY.md](../../SECURITY.md) อย่าเปิด issue สาธารณะ

## 1. สรุป

| หมวด | ผ่าน | ไม่ผ่าน | ไม่เกี่ยวข้อง | ผู้ deploy | รวม |
|---|--:|--:|--:|--:|--:|
| V1 การ encode และล้างข้อมูล | 16 | 3 | 8 | 0 | 27 |
| V2 การตรวจค่าและตรรกะของงาน | 9 | 2 | 0 | 0 | 11 |
| V3 หน้าเว็บ | 10 | 9 | 0 | 0 | 19 |
| V4 API | 4 | 1 | 4 | 1 | 10 |
| V5 ไฟล์ | 5 | 3 | 1 | 0 | 9 |
| V6 การยืนยันตัวตน | 23 | 8 | 4 | 0 | 35 |
| V7 Session | 12 | 6 | 0 | 0 | 18 |
| V8 สิทธิ์ | 7 | 0 | 0 | 0 | 7 |
| V9 Token | 6 | 0 | 1 | 0 | 7 |
| V10 OAuth และ OIDC | 7 | 1 | 21 | 0 | 29 |
| V11 การเข้ารหัส | 8 | 5 | 1 | 0 | 14 |
| V12 การสื่อสาร | 0 | 0 | 1 | 8 | 9 |
| V13 การตั้งค่า | 4 | 6 | 0 | 3 | 13 |
| V14 การปกป้องข้อมูล | 0 | 9 | 0 | 0 | 9 |
| V15 การเขียนโค้ดและสถาปัตยกรรม | 8 | 5 | 0 | 0 | 13 |
| V16 Log และ error | 5 | 11 | 0 | 0 | 16 |
| V17 WebRTC | 0 | 0 | 7 | 0 | 7 |
| **รวม** | **124** | **69** | **48** | **12** | **253** |

- รอบแรกของการตรวจพบข้อที่ไม่ผ่าน 96 ข้อ แก้แล้ว 24 ข้อ และอีก 3 ข้อเรื่อง TLS กลายเป็นงานของผู้ deploy เพราะ CMS เตือนและมีตัวเลือกให้แล้ว
- ที่เหลือ 69 ข้อประเมินว่าเสี่ยงต่ำ 8 ข้อในนั้นเป็นข้อของระดับ 1 ส่วนใหญ่เป็นเอกสารที่ยังไม่ได้เขียน, header ที่ยังไม่ครบทุก response และรูปแบบ log เริ่มต้น
- **ผลนี้เป็นของโปรเจกต์ใหม่** จาก `create-easy-cms` ที่รันบน production ข้อที่มี ◇ ขึ้นกับค่าที่เว็บเดิมต้องเปิดเอง ดูหัวข้อ 3

## 2. แก้แล้วจากการตรวจรอบนี้

| เรื่อง | ASVS | ออกใน |
|---|---|---|
| คำขอเดียวหรือ query ที่ซ้อนกันทำให้ server หยุดตอบ | 4.3.1, 15.3.6 | 1.67.0 |
| งานเบื้องหลังใช้สิทธิ์เกินกว่า API key หรือ tenant ที่สั่ง | 8.2.1, 8.4.1 | 1.67.0 |
| ข้อมูลที่ผู้เข้าชมส่งผ่านฟอร์มเห็นได้เฉพาะทีมงาน | 8.2.2 | 1.67.0 |
| ตรวจสิทธิ์และขนาดก่อนอ่านไฟล์, สิทธิ์ระดับ field ตอนอัปโหลด | 5.2.1, 15.3.3 | 1.68.0 |
| จำกัดการเดารหัสต่อเครือข่ายและต่อบัญชี แม้คำขอมาพร้อมกัน | 6.3.1 | 1.68.0 |
| state machine ไม่เปิดเผย field และชื่อที่ผู้เรียกไม่มีสิทธิ์เห็น | 8.2.3 | 1.68.0 |
| session จบเมื่อไม่ได้ใช้, หน้ารายการ session, ปิดบัญชีแล้ว session จบถาวร | 7.3.1, 7.4.2, 7.4.3, 7.5.2 | หลัง 1.68.0 |
| ยืนยันตัวตนซ้ำก่อนเปลี่ยนวิธีเข้าสู่ระบบ | 7.5.1 | หลัง 1.68.0 |
| ปฏิเสธรหัสผ่านที่เคยรั่ว, audit log เปิดในโปรเจกต์ใหม่ | 6.2.12, 16.3.1 | หลัง 1.68.0 |
| ตรวจลายเซ็นของ ID token | 6.8.2, 9.1.1, 9.1.2 | หลัง 1.68.0 |
| ที่อยู่ที่พิมพ์ใน admin ต่อเข้าเครือข่ายภายในไม่ได้ถ้าไม่อนุญาต | 1.3.6, 13.2.4 | หลัง 1.68.0 |
| เพดานของร้านค้าและบันทึกความยินยอม, จำ sitemap ไว้ | 2.1.3, 2.4.1, 15.2.2 | หลัง 1.68.0 |
| TLS ของ SMTP และคำเตือนของ Postgres | 12.3.1, 12.3.2, 12.3.4 | หลัง 1.68.0 |

เหตุผลของค่าเริ่มต้นอยู่ใน [ADR-0085](../adr/0085-account-protection.md) และ [ADR-0086](../adr/0086-outgoing-connections.md)

## 3. เว็บเดิมต้องเปิดเอง (◇)

โปรเจกต์ที่สร้างก่อนรุ่นเหล่านี้อัปเดตแล้วทำงานเหมือนเดิม จึงต้องตั้งเองเพื่อให้ได้ผลตามตาราง

| ตั้งค่า | ได้ข้อ |
|---|---|
| `rateLimit: {}` | 2.4.1, 15.2.2 |
| `auth.breachedPasswords: true` | 6.2.12 |
| `integrationHosts: []` หรือรายการ host ภายในที่ใช้จริง | 1.3.6, 13.2.4 |

ควรตั้ง `auth.totp.requiredRoles: ['admin']` และ `audit: true` ด้วย ทั้งสองอย่างเปิดอยู่ในโปรเจกต์ใหม่

## 4. ไม่ผ่านโดยตั้งใจ

สี่เรื่องนี้เลือกไว้แล้ว สามเรื่องแรกเคยประเมินว่าเสี่ยงระดับกลาง และลดลงด้วยสิ่งที่เขียนในช่อง "ทำอะไรแทน"

| ข้อ | เพราะอะไร | ทำอะไรแทน |
|---|---|---|
| 6.3.3 สองขั้นสำหรับทุกคน | บังคับทุกบทบาททำให้เว็บเล็กเริ่มใช้ยาก | บังคับ admin ในโปรเจกต์ใหม่ เว็บเดิมมีคำเตือนบนแดชบอร์ด ถ้าต้องการให้ผ่าน ให้ใส่ทุกบทบาทของทีมงานใน `auth.totp.requiredRoles` |
| 6.3.4, 6.8.4 SSO ที่ไม่บอกว่าใช้สองขั้น | ปฏิเสธทันทีจะล็อกคนของเว็บเดิมออก | เตือนใน log ตั้ง `mfa: true` หรือ `mfa: 'claims'` ที่ผู้ให้บริการ |
| 3.5.4 หน้า admin อยู่ origin เดียวกับหน้าเว็บ | ติดตั้งครั้งเดียวได้ทั้งเว็บและ CMS | [คู่มือความปลอดภัย](../../website/guide/security.md)บอกความเสี่ยงของสคริปต์ภายนอก และแนะนำให้แยก host ด้วย standalone server |
| 6.5.5 รหัสจากแอปรับช่วงก่อนและหลัง | นาฬิกาของโทรศัพท์คลาดเคลื่อนได้ ([ADR-0084](../adr/0084-totp.md)) | รหัสใช้ได้ครั้งเดียวและจำกัดจำนวนครั้ง |

### งานที่ตามมา

ข้ออื่นที่ไม่ผ่านอีก 64 ข้ออยู่ใน issue ตามเรื่อง

| เรื่อง | Issue | ข้อ |
|---|---|---|
| เอกสารที่ยังขาด | [#656](https://github.com/maritonx/easy-cms/issues/656) | 5.1.1, 6.1.3, 7.1.1, 7.1.2, 7.1.3, 11.1.1, 11.1.2, 13.1.1, 13.2.3, 13.2.5, 14.1.1, 14.1.2, 14.2.4, 15.1.1, 15.2.1, 15.1.3, 16.1.1 |
| Header, cookie, redirect และ cache | [#657](https://github.com/maritonx/easy-cms/issues/657) | 3.3.1, 3.3.3, 3.4.1, 3.4.3, 3.4.4, 3.4.6, 3.5.5, 3.7.2, 4.1.3, 5.4.1, 14.2.2, 14.3.2 |
| เหตุการณ์ความปลอดภัยและรูปแบบ log | [#658](https://github.com/maritonx/easy-cms/issues/658) | 16.2.1, 16.2.2, 16.2.4, 16.2.5, 16.3.2, 16.3.3, 16.4.1, 16.4.3, 16.5.1 |
| รหัสผ่าน session และลิงก์ | [#659](https://github.com/maritonx/easy-cms/issues/659) | 6.1.2, 6.2.11, 6.2.4, 7.2.4, 7.4.5, 7.6.2, 10.1.2, 14.2.1, 14.2.3, 14.3.1, 14.3.3 |
| Key, credentials และโหมด production | [#660](https://github.com/maritonx/easy-cms/issues/660) | 11.2.2, 11.4.4, 11.5.1, 13.2.1, 13.3.1, 13.4.2 |
| อัปโหลด การเรียกออก และ SBOM | [#661](https://github.com/maritonx/easy-cms/issues/661) | 1.1.1, 1.3.4, 1.3.5, 5.4.3, 15.1.2, 15.3.2, 16.5.2 |
| ร้านค้า: คำสั่งซื้อกับสต็อก | [#662](https://github.com/maritonx/easy-cms/issues/662) | 2.3.3, 2.3.4 |

## 5. หน้าที่ของผู้ deploy

- **HTTPS:** redirect จาก HTTP, ใช้ TLS 1.2 ขึ้นไปกับชุดรหัสที่แนะนำ และเข้ารหัสระหว่าง proxy กับ instance เมื่ออยู่คนละเครื่อง (4.1.2, 12.1.1, 12.1.2, 12.2.1, 12.2.2, 12.3.3)
- **ฐานข้อมูล:** ใช้ `sslmode=verify-full` เมื่ออยู่คนละเครือข่าย หรือใส่ CA ด้วย `postgres({ ssl })` และให้แอปใช้ role ที่อ่านเขียนข้อมูลได้อย่างเดียว (12.3.1, 12.3.2, 12.3.4, 13.2.2)
- **Secret:** ค่าสุ่มอย่างน้อย 32 ตัว (`openssl rand -hex 32`) สำหรับ `EASY_CMS_SECRET`, `CRON_SECRET` และ `backups.encryptionKey` จำกัดคนที่อ่าน environment ได้ (13.3.2)
- **ไฟล์:** ไม่วาง `.git` ในโฟลเดอร์ที่แอปอ่านได้ (13.4.1) และ `backups.storage` ต้องไม่เป็น bucket สาธารณะ
- **อัปโหลด:** อนุญาต `image/svg+xml` เฉพาะเมื่อไว้ใจคนที่อัปโหลด และเสิร์ฟ bucket สาธารณะจาก domain อื่น
- **Proxy:** เปิด `trustProxy` เฉพาะหลัง proxy ที่เขียน `X-Forwarded-For` เอง Docker image เปิดไว้แล้ว ถ้าต่อกับอินเทอร์เน็ตโดยตรงให้ตั้ง `EASY_CMS_TRUST_PROXY=false`
- **Production:** ตั้ง `NODE_ENV=production` เสมอ

## 6. ผลทุกข้อ

✅ ผ่าน · ❌ ไม่ผ่าน · ➖ ไม่เกี่ยวข้อง · 🔧 ผู้ deploy ต้องทำ · ◇ เว็บเดิมต้องเปิดเอง

พาธเริ่มจาก `packages/` ยกเว้นที่ขึ้นต้นด้วย `website/` หรือ `docker/` ชื่อในวงเล็บคือชื่อในไฟล์นั้น
ข้อที่ไม่ผ่านบอกแค่ว่าขาดอะไร ช่องโหว่ที่พบใหม่เปิดเผยหลัง release ที่แก้

### V1 การ encode และล้างข้อมูล

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 1.1.1 | 2 | ❌ | พาธถูก decode ซ้ำในสอง route ของ admin ชื่อที่มี % จึงใช้ไม่ได้ |
| 1.1.2 | 2 | ✅ | เก็บข้อความดิบ แล้ว escape ตอนแสดงผล: `richtext/src/index.ts` (`renderRichText`), `core/src/csv.ts` (`csvCell`), `plugin-seo/src/sitemap.ts` |
| 1.2.1 | 1 | ✅ | หน้า admin ไม่มี v-html และ HTML ของ plugin ผ่าน `esc`: `plugin-seo/src/admin.ts`, `plugin-analytics/src/admin-page.ts`; อีเมล escape ใน `plugin-ecommerce/src/emails.ts` |
| 1.2.2 | 1 | ✅ | ลิงก์รับแค่ http, https, mailto, tel: `richtext/src/index.ts` (`safeUrl`); key ของ S3 ถูก encode ใน `storage-s3/src/index.ts` |
| 1.2.3 | 1 | ✅ | JSON ใน script escape เครื่องหมาย <: `plugin-seo/src/meta.ts` (`jsonLdScript`), `plugin-analytics/src/script.ts` |
| 1.2.4 | 1 | ✅ | ทุก query ผูกค่าเป็น parameter และ escape wildcard ของ LIKE: `drizzle/src/query.ts`, `drizzle/src/database.ts` |
| 1.2.5 | 1 | ✅ | แพ็กเกจฝั่ง server ไม่เรียกโปรแกรมอื่น มีแต่ตัวติดตั้ง ซึ่งส่ง argument เป็น array: `create-easy-cms/src/index.ts` |
| 1.2.6 | 2 | ➖ | ไม่ใช้ LDAP |
| 1.2.7 | 2 | ➖ | ไม่ใช้ XPath หรือ XML query |
| 1.2.8 | 2 | ➖ | ไม่ใช้ LaTeX |
| 1.2.9 | 2 | ✅ | `RegExp` ที่สร้างตอนรันรับค่าจาก config เท่านั้น ไม่รับจากคำขอ: `drizzle/src/documents.ts`, `cli/src/index.ts` |
| 1.3.1 | 1 | ✅ | Rich text เก็บเป็น JSON และแสดงเฉพาะ node ที่รู้จัก: `richtext/src/index.ts` (`renderRichText`) |
| 1.3.2 | 1 | ✅ | ไม่มี eval, new Function หรือ node:vm นอกไฟล์เทสต์ |
| 1.3.3 | 2 | ✅ | จำกัดค่าก่อนใช้ในที่อันตราย: ชื่อไฟล์ใน `core/src/media.ts`, อีเมลใน `plugin-form-builder/src/validate.ts`, สูตรใน `core/src/csv.ts` |
| 1.3.4 | 2 | ❌ | SVG ปิดเป็นค่าเริ่มต้น แต่เมื่อเปิดแล้วไม่มีการล้างเนื้อหาไฟล์ ดู "อัปโหลด" ในหัวข้อ 5 |
| 1.3.5 | 2 | ❌ | ผลลัพธ์ Markdown กัน code block ไม่ครบทุกกรณี (หน้าเว็บที่แสดงเป็น HTML ไม่กระทบ) |
| 1.3.6 | 2 | ✅ | ที่อยู่ที่พิมพ์ใน admin ตรวจที่ IP ที่ต่อจริง: `core/src/outgoing.ts`, `core/src/runtime/node/outgoing.ts`; เทสต์ `integration/test/connections.test.ts`, `core/test/outgoing.test.ts`. อัปโหลดจากลิงก์: `core/src/runtime/node/remote-file.ts` ◇ |
| 1.3.7 | 2 | ✅ | ไม่มี template engine อีเมลของฟอร์มแทนเฉพาะชื่อ field ที่มีจริง: `plugin-form-builder/src/emails.ts` |
| 1.3.8 | 2 | ➖ | ไม่ใช่ Java จึงไม่มี JNDI |
| 1.3.9 | 2 | ➖ | ไม่ใช้ memcache |
| 1.3.10 | 2 | ✅ | ไม่ใช้ format string กับข้อมูลผู้ใช้: `plugin-form-builder/src/emails.ts` |
| 1.3.11 | 2 | ✅ | อีเมลที่รับห้ามมีช่องว่าง จุลภาค หรือวงเล็บมุม และตัดบรรทัดใหม่ในหัวเรื่อง: `plugin-form-builder/src/validate.ts`, `plugin-form-builder/src/emails.ts` |
| 1.4.1 | 2 | ➖ | JavaScript จัดการหน่วยความจำเอง ไม่มีโค้ด native ของเรา |
| 1.4.2 | 2 | ✅ | id ต้องเป็นจำนวนเต็มที่ปลอดภัย และ limit, page, depth มีช่วง: `core/src/document.ts`, `core/src/rest/query.ts`; เทสต์ `core/test/rest-query.test.ts` |
| 1.4.3 | 2 | ➖ | หน่วยความจำคืนด้วย garbage collector |
| 1.5.1 | 1 | ➖ | ไม่มีตัวอ่าน XML; SVG แค่ดูชนิดจากข้อความ |
| 1.5.2 | 2 | ✅ | รับแต่ JSON ที่เป็น object: `core/src/rest/handler.ts` (`readJson`); ตั๋วอัปโหลดลงลายเซ็น |

### V2 การตรวจค่าและตรรกะของงาน

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 2.1.1 | 1 | ✅ | `website/guide/fields.md` และ `website/guide/rest-api.md` บอกกฎตรวจค่าของแต่ละชนิด |
| 2.1.2 | 2 | ✅ | `website/guide/fields.md` และ `website/guide/access-control.md` มีตัวอย่างกฎที่ดูหลาย field ร่วมกัน |
| 2.1.3 | 2 | ✅ | เพดานอยู่ในคู่มือ: `website/guide/security.md`, `website/guide/auth.md`, `website/guide/ecommerce.md`, `website/guide/graphql.md` |
| 2.2.1 | 1 | ✅ | ทุกการเขียนผ่าน `validateFields`: `core/src/document.ts`; เพดานของ list ใน `core/src/rest/query.ts` |
| 2.2.2 | 1 | ✅ | ตรวจใน Local API ฝั่ง server เสมอ: `core/src/local-api.ts`; ฟอร์มตรวจซ้ำใน `plugin-form-builder/src/plugin.ts` |
| 2.2.3 | 2 | ✅ | ตัวตรวจได้เอกสารทั้งฉบับ และร้านค้าตรวจตัวเลือกสินค้า ประเทศ กับยอดเงินให้ตรงกัน: `plugin-ecommerce/src/shop.ts`, `plugin-ecommerce/src/stripe.ts` |
| 2.3.1 | 1 | ✅ | ข้ามขั้นไม่ได้: คำสั่งซื้อเกิดหลังยืนยันการจ่าย (`plugin-ecommerce/test/shop.test.ts`), state machine (`integration/test/state-machine.test.ts`), TOTP (`integration/test/totp.test.ts`) |
| 2.3.2 | 2 | ✅ | เพดานที่เขียนไว้ถูกบังคับ: `integration/test/rate-limit.test.ts`, `integration/test/hardening.test.ts`, `core/src/bulk.ts` |
| 2.3.3 | 2 | ❌ | การสร้างคำสั่งซื้อไม่ได้อยู่ใน transaction เดียวกับการตัดสต็อก ถ้าล้มกลางทางสต็อกอาจไม่ถูกคืน |
| 2.3.4 | 2 | ❌ | สต็อกไม่ติดลบ แต่คำสั่งซื้อแบบโอนเงินสองรายการที่มาพร้อมกันสั่งชิ้นสุดท้ายได้ทั้งคู่ (ติดธงให้ร้านเห็น) |
| 2.4.1 | 2 | ✅ | `rateLimit` เปิดในโปรเจกต์ใหม่ (`create-easy-cms/src/templates.ts`); ร้านค้ามี `maxUnpaidOrders` และเพดานต่อ IP: `plugin-ecommerce/src/plugin.ts` ◇ |

### V3 หน้าเว็บ

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 3.2.1 | 1 | ✅ | ไฟล์อัปโหลดส่งพร้อม nosniff และ CSP sandbox: `core/src/rest/handler.ts`; เทสต์ `integration/test/upload.test.ts` |
| 3.2.2 | 1 | ✅ | แสดงข้อความด้วย Vue หรือผ่าน `esc`: `plugin-analytics/src/admin-page.ts`, `plugin-form-builder/src/element.ts`, `plugin-ecommerce/src/admin.ts` |
| 3.3.1 | 1 | ❌ | cookie ของ session, CSRF และ SSO มี `__Host-` แล้ว ยังขาด cookie เลือก tenant และ cookie ความยินยอม ซึ่งไม่มีข้อมูลลับ |
| 3.3.2 | 2 | ✅ | cookie ทุกตัวเป็น `SameSite=Lax`: `core/src/rest/handler.ts`, `admin/app/src/components/SwitcherSelect.vue`; เทสต์ `integration/test/rest.test.ts` |
| 3.3.3 | 2 | ❌ | cookie สองตัวใน V3.3.1 และยังอ่านชื่อ cookie แบบเก่าอยู่ |
| 3.3.4 | 2 | ✅ | cookie ของ session และ SSO เป็น HttpOnly และ token ไม่อยู่ใน body: `core/src/rest/handler.ts` (`setSessionCookies`); เทสต์ `integration/test/rest.test.ts` |
| 3.4.1 | 1 | ❌ | HSTS หนึ่งปีมีใน REST และหน้า admin บน production แต่ไม่มี includeSubDomains และไม่ครบทุก response |
| 3.4.2 | 1 | ✅ | CORS ปิดเป็นค่าเริ่มต้น credentials ได้เฉพาะ `trustedOrigins`: `core/src/rest/handler.ts`; เทสต์ `integration/test/rest.test.ts` |
| 3.4.3 | 2 | ❌ | หน้า admin มี CSP ที่เข้มแล้ว แต่ base-uri ยังเป็น 'self' และคำตอบของ API ไม่มี CSP |
| 3.4.4 | 2 | ❌ | คำตอบของ plugin และ health check บางส่วนไม่มี nosniff |
| 3.4.5 | 2 | ✅ | หน้า admin ส่ง Referrer-Policy: same-origin: `admin/server/index.ts`; เทสต์ `admin/test/server.test.ts` |
| 3.4.6 | 2 | ❌ | มี frame-ancestors เฉพาะหน้า admin ยังไม่มีในคำตอบของ API และไฟล์ |
| 3.5.1 | 1 | ✅ | ทุกคำขอที่เขียนผ่าน `checkCsrf`: `core/src/rest/handler.ts`; เทสต์ `integration/test/rest.test.ts` |
| 3.5.2 | 1 | ✅ | ตรวจ Origin กับ Sec-Fetch-Site และบังคับ header เอง ไม่พึ่ง preflight: `core/src/rest/handler.ts` (`checkCsrf`) |
| 3.5.3 | 1 | ✅ | การเขียนไม่ใช้ GET และ GraphQL ปฏิเสธ mutation ทาง GET: `plugin-graphql/src/http.ts`, `core/src/rest/handler.ts` |
| 3.5.4 | 2 | ❌ | เมื่อใช้ Nuxt หรือ Next หน้า admin อยู่ origin เดียวกับหน้าเว็บ ดูหัวข้อ 4 |
| 3.5.5 | 2 | ❌ | หน้า preview ใน admin ตรวจผู้ส่งข้อความแล้ว แต่ยังไม่ตรวจ origin |
| 3.7.1 | 2 | ✅ | หน้า admin เป็น Vue ธรรมดา ไม่มี Flash หรือ applet และตั้ง object-src 'none': `admin/server/index.ts` |
| 3.7.2 | 2 | ❌ | ปลายทางหลัง SSO จำกัดในหน้า admin แล้ว แต่เมื่อปิดหน้า admin การตรวจยังไม่ครบ |

### V4 API

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 4.1.1 | 1 | ✅ | ทุกคำตอบบอกชนิดและ charset: `core/src/rest/handler.ts`, `core/src/rest/export-csv.ts`, `core/src/rest/realtime.ts`, `plugin-seo/src/plugin.ts` |
| 4.1.2 | 2 | 🔧 | redirect จาก HTTP เป็นงานของ proxy: `website/guide/security.md` |
| 4.1.3 | 2 | ❌ | core ใช้ X-Forwarded-* เฉพาะเมื่อเปิด trustProxy แต่ plugin หลาย tenant ยังไม่ใช้กฎเดียวกันกับชื่อ host |
| 4.2.1 | 2 | ✅ | ใช้ตัวอ่าน HTTP ของ Node ในโหมดเข้มตามค่าเริ่มต้น: `cli/src/serve.ts` |
| 4.3.1 | 2 | ✅ | จำกัดความลึก จำนวนเอกสาร และจำนวน token ของ query: `plugin-graphql/src/limits.ts` (`depthOf`); เทสต์ `plugin-graphql/test/graphql.test.ts` |
| 4.3.2 | 2 | ✅ | introspection และ GraphiQL ปิดบน production: `plugin-graphql/src/plugin.ts` |
| 4.4.1 | 1 | ➖ | ไม่มี WebSocket; ข้อมูลสดใช้ server-sent events |
| 4.4.2 | 2 | ➖ | ไม่มี WebSocket |
| 4.4.3 | 2 | ➖ | ไม่มี WebSocket |
| 4.4.4 | 2 | ➖ | ไม่มี WebSocket |

### V5 ไฟล์

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 5.1.1 | 2 | ❌ | คู่มือบอกชนิดและขนาดแล้ว ยังไม่บอกเรื่องไฟล์บีบอัดและว่าไม่มีการสแกนไวรัส |
| 5.2.1 | 1 | ✅ | จำกัดขนาดและตรวจสิทธิ์ก่อนอ่านไฟล์: `core/src/rest/handler.ts` (`checkMayUpload`, `readUpload`); เทสต์ `integration/test/hardening.test.ts` |
| 5.2.2 | 1 | ✅ | ชนิดมาจากเนื้อหาไฟล์และเป็นตัวกำหนดนามสกุล: `core/src/media.ts`; เทสต์ `integration/test/upload.test.ts`, `integration/test/direct-uploads.test.ts` |
| 5.2.3 | 2 | ➖ | server ไม่แตกไฟล์บีบอัดที่อัปโหลด |
| 5.3.1 | 1 | ✅ | ไฟล์อยู่นอก web root และส่งเป็น byte พร้อมชนิดที่ตรวจแล้ว: `core/src/runtime/node/disk-storage.ts`, `core/src/rest/handler.ts` |
| 5.3.2 | 1 | ✅ | ชื่อไฟล์สร้างใหม่ และปฏิเสธพาธนอกโฟลเดอร์: `core/src/media.ts`, `core/src/runtime/node/disk-storage.ts`; เทสต์ `core/test/media.test.ts` |
| 5.4.1 | 2 | ❌ | ตรวจชื่อที่ขอแล้ว แต่ไฟล์สื่อไม่มี Content-Disposition |
| 5.4.2 | 2 | ✅ | ชื่อไฟล์ใน header สร้างจาก server หรือเหลือเฉพาะตัวอักษรที่ปลอดภัย: `core/src/rest/export-csv.ts`, `core/src/rest/handler.ts` |
| 5.4.3 | 2 | ❌ | ไม่มีการสแกนไวรัสหรือจุดต่อตัวสแกน (ค่าเริ่มต้นให้เฉพาะทีมงานอัปโหลด) |

### V6 การยืนยันตัวตน

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 6.1.1 | 1 | ✅ | `website/guide/auth.md` และ `website/guide/security.md` บอกเพดานการ login และวิธีไม่ให้ใครล็อกบัญชีคนอื่น |
| 6.1.2 | 2 | ❌ | ยังไม่มีรายการคำเฉพาะของเว็บที่ห้ามใช้เป็นรหัสผ่าน |
| 6.1.3 | 2 | ❌ | ทางเข้าสู่ระบบเขียนไว้หลายหน้า ยังไม่มีหน้าที่รวมทุกทาง |
| 6.2.1 | 1 | ✅ | อย่างน้อย 8 ตัว: `core/src/auth/password.ts` (`MIN_PASSWORD_LENGTH`), `core/src/local-api.ts` (`splitPassword`); เทสต์ `integration/test/auth.test.ts` |
| 6.2.2 | 1 | ✅ | เปลี่ยนรหัสผ่านเองได้: `admin/app/src/views/AccountView.vue` |
| 6.2.3 | 1 | ✅ | ต้องใส่รหัสเดิม และรหัสจากแอปถ้ามี: `core/src/local-api.ts` (`currentPassword`, `currentCode`); เทสต์ `integration/test/accounts.test.ts` |
| 6.2.4 | 1 | ❌ | รายการรหัสที่ใช้บ่อยมีราว 2,000 รหัส ASVS ขอ 3,000 (การตรวจรหัสที่รั่วใน V6.2.12 ครอบคลุมกว่า) |
| 6.2.5 | 1 | ✅ | ไม่มีกฎผสมตัวอักษร: `core/src/local-api.ts` (`splitPassword`) |
| 6.2.6 | 1 | ✅ | ช่องรหัสผ่านเป็นชนิด password: `admin/app/src/views/LoginView.vue`, `admin/app/src/views/SetupView.vue`, `admin/app/src/views/ResetPasswordView.vue` |
| 6.2.7 | 1 | ✅ | วางรหัสและใช้ตัวจัดการรหัสผ่านได้: `admin/app/src/views/LoginView.vue` (`current-password`) |
| 6.2.8 | 1 | ✅ | ตรวจรหัสตามที่พิมพ์ ไม่ตัด ไม่เปลี่ยนตัวพิมพ์ (ปรับ Unicode เป็น `NFKC` ตาม NIST): `core/src/auth/password.ts` |
| 6.2.9 | 2 | ✅ | ไม่มีความยาวสูงสุด นอกจากขนาด body 1 MB: `core/src/local-api.ts` (`splitPassword`) |
| 6.2.10 | 2 | ✅ | ไม่บังคับเปลี่ยนรหัสตามเวลา: `core/src/auth/auth.ts` |
| 6.2.11 | 2 | ❌ | ยังไม่ปฏิเสธรหัสที่เป็นชื่อเว็บหรืออีเมลของผู้ใช้ |
| 6.2.12 | 2 | ✅ | `breachedPasswords` ถาม Have I Been Pwned โดยส่งแค่ 5 ตัวแรกของ hash: `core/src/local-api.ts`, `create-easy-cms/src/templates.ts`; เทสต์ `integration/test/accounts.test.ts` ◇ |
| 6.3.1 | 1 | ✅ | นับก่อนตรวจรหัส ต่ออีเมล+IP ต่อเครือข่าย และต่อบัญชี: `core/src/auth/auth.ts` (`countLogin`); เทสต์ `integration/test/hardening.test.ts` |
| 6.3.2 | 1 | ✅ | ไม่มีบัญชีเริ่มต้น และ admin คนแรกต้องใช้รหัส setup: `integration/test/setup-code.test.ts`, `integration/test/accounts.test.ts` |
| 6.3.3 | 2 | ❌ | บังคับแอปยืนยันตัวตนเฉพาะ admin ของโปรเจกต์ใหม่ บทบาทอื่นเลือกเอง ดูหัวข้อ 4 |
| 6.3.4 | 2 | ❌ | SSO ที่ไม่บอกว่าใช้สองขั้นยังเข้าได้แม้บทบาทนั้นต้องใช้ ดูหัวข้อ 4 |
| 6.4.1 | 1 | ✅ | ลิงก์ลงลายเซ็น มีวันหมดอายุ และใช้ได้ครั้งเดียว: `core/src/auth/tokens.ts`; เทสต์ `integration/test/password-links.test.ts`, `integration/test/hardening.test.ts` |
| 6.4.2 | 1 | ✅ | ไม่มีคำใบ้รหัสผ่านหรือคำถามลับ กู้คืนด้วยลิงก์อีเมล รหัสกู้คืน หรือ admin: `website/guide/auth.md` |
| 6.4.3 | 2 | ✅ | ตั้งรหัสใหม่แล้วยังต้องใส่รหัสจากแอป: `core/src/auth/auth.ts` (`checkSecondStep`); เทสต์ `integration/test/totp.test.ts` |
| 6.4.4 | 2 | ✅ | แอปหายใช้รหัสกู้คืน หรือให้ admin คนอื่นรีเซ็ต: `core/src/auth/totp.ts`, `website/guide/auth.md`; เทสต์ `integration/test/totp.test.ts` |
| 6.5.1 | 2 | ✅ | รหัสจากแอปและรหัสกู้คืนใช้ได้ครั้งเดียว แม้ส่งพร้อมกัน: `core/src/auth/totp.ts` (`lastStep`); เทสต์ `integration/test/totp.test.ts` |
| 6.5.2 | 2 | ✅ | รหัสกู้คืนเก็บเป็น `scrypt` พร้อม salt: `core/src/auth/totp-codes.ts` |
| 6.5.3 | 2 | ✅ | สร้างจาก `randomBytes`: `core/src/auth/totp-codes.ts` |
| 6.5.4 | 2 | ✅ | รหัสกู้คืนมี 50 บิต (ASVS ขอ 20): `core/src/auth/totp-codes.ts` (`RECOVERY_LENGTH`) |
| 6.5.5 | 2 | ❌ | รหัสหนึ่งช่วงยาว 30 วินาที แต่รับช่วงก่อนและหลังด้วย ดูหัวข้อ 4 |
| 6.6.1 | 2 | ➖ | ไม่มีการยืนยันทาง SMS หรือโทรศัพท์ |
| 6.6.2 | 2 | ➖ | ไม่มีรหัสยืนยันที่ส่งทางช่องทางอื่น |
| 6.6.3 | 2 | ➖ | ไม่มีรหัสยืนยันที่ส่งทางช่องทางอื่น |
| 6.8.1 | 2 | ✅ | หาบัญชีจาก provider คู่กับ subject ไม่ใช่อีเมล: `core/src/auth/sso.ts`; เทสต์ `integration/test/sso.test.ts` |
| 6.8.2 | 2 | ✅ | ตรวจลายเซ็นของ ID token กับ key ของผู้ให้บริการ: `auth-oauth/src/index.ts` (`validateApplicationLevelSignature`); เทสต์ `auth-oauth/test/oauth.test.ts` |
| 6.8.3 | 2 | ➖ | ไม่รองรับ SAML |
| 6.8.4 | 2 | ❌ | ตรวจ `amr` ได้เมื่อตั้ง `mfa: 'claims'` แต่ถ้าไม่ตั้ง ระบบไม่ถือว่าเป็นขั้นเดียว ดูหัวข้อ 4 |

### V7 Session

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 7.1.1 | 2 | ❌ | อายุ session อยู่ในคู่มือและ ADR-0085 แต่ยังไม่บอกเหตุผลที่ต่างจาก NIST SP 800-63B |
| 7.1.2 | 2 | ❌ | ไม่จำกัดจำนวน session ต่อบัญชี และยังไม่ได้เขียนไว้ |
| 7.1.3 | 2 | ❌ | คู่มือ SSO ยังไม่บอกว่า logout ไม่จบ session ที่ผู้ให้บริการ และการปิดบัญชีที่นั่นมีผลเมื่อใด |
| 7.2.1 | 1 | ✅ | ตรวจทุกคำขอที่ server จากลายเซ็นและแถวในฐานข้อมูล: `core/src/auth/auth.ts` (`verify`) |
| 7.2.2 | 1 | ✅ | session ใช้ token สุ่มใหม่ทุกครั้ง: `core/src/auth/auth.ts` (`startSession`) |
| 7.2.3 | 1 | ✅ | token สุ่ม 256 บิต เก็บเป็น hash: `core/src/auth/tokens.ts`; เทสต์ `integration/test/auth.test.ts` |
| 7.2.4 | 1 | ❌ | login ใหม่ได้ token ใหม่ แต่ token เดิมของเบราว์เซอร์นั้นยังไม่ถูกยกเลิก |
| 7.3.1 | 2 | ✅ | session ของทีมงานจบเมื่อไม่ได้ใช้ 24 ชั่วโมง: `core/src/auth/auth.ts` (`idleTimeout`); เทสต์ `integration/test/accounts.test.ts` |
| 7.3.2 | 2 | ✅ | อายุสูงสุด 7 วันและไม่ต่ออายุ: `core/src/auth/auth.ts` (`tokenExpiration`); เทสต์ `integration/test/auth.test.ts` |
| 7.4.1 | 1 | ✅ | logout ลบ session และ cookie: `core/src/auth/auth.ts` (`logout`), `core/src/rest/handler.ts` (`clearSessionCookies`) |
| 7.4.2 | 1 | ✅ | ปิดหรือลบบัญชีแล้วทุก session จบถาวร: `core/src/local-api.ts` (`revokeSessions`); เทสต์ `integration/test/accounts.test.ts` |
| 7.4.3 | 2 | ✅ | เปลี่ยนรหัสหรือตั้งแอปแล้ว session อื่นจบ, เลิกเชื่อมผู้ให้บริการจบ session ที่มาจากที่นั่น และหน้า Account จบที่เหลือได้: `core/src/auth/totp.ts` (`endSessions`), `core/src/auth/sso.ts` |
| 7.4.4 | 2 | ✅ | ปุ่มออกจากระบบอยู่ในเมนูบัญชีทุกหน้า: `admin/app/src/components/AccountMenu.vue` |
| 7.4.5 | 2 | ❌ | admin จบ session ของคนอื่นได้ทางอ้อมเท่านั้น (ปิดบัญชี เปลี่ยนรหัส หรือรีเซ็ตแอป) |
| 7.5.1 | 2 | ✅ | เปลี่ยนรหัส อีเมล หรือผู้ให้บริการต้องยืนยันตัวตนซ้ำ: `core/src/auth/recent.ts` (`requireRecent`); เทสต์ `integration/test/accounts.test.ts` |
| 7.5.2 | 2 | ✅ | หน้า Account แสดง session และจบทีละตัวหรือทั้งหมดได้: `core/src/rest/handler.ts` (`sessionsRoute`); เทสต์ `integration/test/accounts.test.ts` |
| 7.6.1 | 2 | ✅ | เป็นไปตาม `website/guide/sso.md`: session ไม่เกินอายุที่ตั้ง และต้อง login กับผู้ให้บริการใหม่; เทสต์ `integration/test/provider-roles.test.ts` |
| 7.6.2 | 2 | ❌ | ผู้ให้บริการบางรายที่ยัง login ค้างอยู่ทำให้เกิด session ได้โดยผู้ใช้ไม่ต้องกดยืนยัน |

### V8 สิทธิ์

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 8.1.1 | 1 | ✅ | `website/guide/access-control.md` และ `website/guide/roles.md` อธิบายกฎระดับ collection และเอกสาร |
| 8.1.2 | 2 | ✅ | `website/guide/access-control.md` อธิบายสิทธิ์ระดับ field และ `website/guide/state-machines.md` อธิบาย field ที่ล็อกตามสถานะ |
| 8.2.1 | 1 | ✅ | ตัดสินที่ Local API ทุกทาง งานเบื้องหลังใช้สิทธิ์ของ API key เดิม: `core/src/bulk.ts` (`apiKey`); เทสต์ `integration/test/bulk-access.test.ts`, `integration/test/access.test.ts` |
| 8.2.2 | 1 | ✅ | กฎคืน query ของเอกสารที่เห็นได้ และข้อมูลที่ผู้เข้าชมส่งมาเห็นเฉพาะทีมงาน: `plugin-form-builder/src/plugin.ts`; เทสต์ `integration/test/access.test.ts`, `plugin-form-builder/test/forms.test.ts` |
| 8.2.3 | 2 | ✅ | สิทธิ์ระดับ field ใช้กับผลลัพธ์ ข้อมูลเข้า ตัวกรอง การเรียง และ state machine: `core/src/access-control.ts`, `core/src/local-api.ts` (`transitionHistory`); เทสต์ `integration/test/hardening.test.ts` |
| 8.3.1 | 1 | ✅ | ตัดสินที่ server เท่านั้น ทั้ง REST, GraphQL และ MCP: `core/src/local-api.ts`, `plugin-graphql/src/schema.ts`, `plugin-mcp/src/tools.ts` |
| 8.4.1 | 2 | ✅ | tenant ติดไปกับงานเบื้องหลังด้วย: `core/src/bulk.ts` (`context`); เทสต์ `integration/test/bulk-access.test.ts`, `plugin-multi-tenant/test/multi-tenant.test.ts`, `plugin-multi-tenant/test/site-members.test.ts` |

### V9 Token

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 9.1.1 | 1 | ✅ | token ของเราตรวจ HMAC ก่อนใช้ (`core/src/auth/tokens.ts`) และ ID token ตรวจลายเซ็น: `auth-oauth/src/index.ts` (`validateApplicationLevelSignature`); เทสต์ `auth-oauth/test/oauth.test.ts` |
| 9.1.2 | 1 | ✅ | token ของเราใช้ HMAC-SHA256 ตายตัว ไม่มีช่องบอก algorithm (`core/src/auth/tokens.ts`); ID token รับเฉพาะลายเซ็นแบบ key คู่ เพราะ oauth4webapi ปฏิเสธ none และ HS*: `auth-oauth/src/index.ts` |
| 9.1.3 | 1 | ✅ | key มาจาก `previousSecrets` กับ secret หรือจากผู้ให้บริการที่ตั้งไว้เท่านั้น: `core/src/auth/tokens.ts`, `auth-oauth/src/index.ts`; เทสต์ `integration/test/secret-rotation.test.ts` |
| 9.2.1 | 1 | ✅ | ตรวจวันหมดอายุทุกชนิด: `core/src/auth/tokens.ts`, `core/src/auth/totp.ts`, `core/src/auth/sso.ts`, `core/src/spam.ts` |
| 9.2.2 | 2 | ✅ | แต่ละชนิดลงลายเซ็นใต้ prefix ของตัวเอง ใช้แทนกันไม่ได้: `core/src/auth/tokens.ts`; เทสต์ `integration/test/totp.test.ts` |
| 9.2.3 | 2 | ✅ | ID token ต้องมี client id ของเราใน aud: `auth-oauth/src/index.ts` (`processAuthorizationCodeResponse`) |
| 9.2.4 | 2 | ➖ | ออก token ให้ตัวเองใช้เท่านั้น ไม่มีผู้รับอื่น |

### V10 OAuth และ OIDC

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 10.1.1 | 2 | ✅ | token ของผู้ให้บริการอยู่ที่ server และเก็บแบบเข้ารหัส: `core/src/integrations.ts`, `auth-oauth/src/index.ts` |
| 10.1.2 | 2 | ❌ | การ login ใช้ state, nonce และ PKCE ผูกกับเบราว์เซอร์แล้ว แต่การเชื่อมบริการในหน้า Integrations ยังผูกแค่กับผู้ใช้ |
| 10.2.1 | 2 | ✅ | login ตรวจ `state` และใช้ PKCE S256: `core/src/auth/sso.ts`, `auth-oauth/src/index.ts`; เทสต์ `auth-oauth/test/oauth.test.ts` |
| 10.2.2 | 2 | ✅ | ผู้ให้บริการแต่ละรายมี callback ของตัวเอง และปฏิเสธการสลับราย: `core/src/auth/sso.ts`; เทสต์ `integration/test/sso.test.ts` |
| 10.3.1 | 2 | ➖ | API ไม่ใช่ OAuth resource server; Bearer คือ API key หรือ session ของเราเอง |
| 10.3.2 | 2 | ➖ | เหมือน V10.3.1 |
| 10.3.3 | 2 | ➖ | เหมือน V10.3.1 |
| 10.3.4 | 2 | ➖ | เหมือน V10.3.1 |
| 10.4.1 | 1 | ➖ | ไม่มี authorization server; เป็น client อย่างเดียว |
| 10.4.2 | 1 | ➖ | เหมือน V10.4.1 |
| 10.4.3 | 1 | ➖ | เหมือน V10.4.1 |
| 10.4.4 | 1 | ➖ | เหมือน V10.4.1 |
| 10.4.5 | 1 | ➖ | เหมือน V10.4.1 |
| 10.4.6 | 2 | ➖ | เหมือน V10.4.1 |
| 10.4.7 | 2 | ➖ | เหมือน V10.4.1 |
| 10.4.8 | 2 | ➖ | เหมือน V10.4.1 |
| 10.4.9 | 2 | ➖ | เหมือน V10.4.1 |
| 10.4.10 | 2 | ➖ | เหมือน V10.4.1 |
| 10.4.11 | 2 | ➖ | เหมือน V10.4.1 |
| 10.5.1 | 2 | ✅ | `nonce` สุ่มใหม่ทุกครั้งและต้องตรงใน ID token: `auth-oauth/src/index.ts`; เทสต์ `auth-oauth/test/oauth.test.ts` |
| 10.5.2 | 2 | ✅ | ระบุผู้ใช้ด้วย subject ของผู้ให้บริการ: `auth-oauth/src/index.ts`, `core/src/auth/sso.ts` |
| 10.5.3 | 2 | ✅ | ปฏิเสธ metadata ที่ issuer ไม่ตรงกับที่ตั้ง: `auth-oauth/src/index.ts` (`processDiscoveryResponse`) |
| 10.5.4 | 2 | ✅ | ตรวจ aud กับ client id: `auth-oauth/src/index.ts` (`processAuthorizationCodeResponse`) |
| 10.5.5 | 2 | ➖ | ไม่มี back-channel logout |
| 10.6.1 | 2 | ➖ | ไม่ได้เป็น OpenID Provider |
| 10.6.2 | 2 | ➖ | ไม่ได้เป็น OpenID Provider |
| 10.7.1 | 2 | ➖ | ไม่มี authorization server จึงไม่มีการให้ความยินยอมแบบ OAuth |
| 10.7.2 | 2 | ➖ | เหมือน V10.7.1 |
| 10.7.3 | 2 | ➖ | เหมือน V10.7.1 |

### V11 การเข้ารหัส

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 11.1.1 | 2 | ❌ | มีขั้นตอนหมุน secret แล้ว ยังไม่มีนโยบายจัดการ key ทุกตัวตามมาตรฐาน |
| 11.1.2 | 2 | ❌ | ยังไม่มีรายการ key และ algorithm ทั้งหมดในที่เดียว |
| 11.2.1 | 2 | ✅ | ใช้ node:crypto, Web Crypto และ oauth4webapi: `core/src/runtime/crypto.ts`, `core/src/runtime/browser/crypto.ts` |
| 11.2.2 | 2 | ❌ | เปลี่ยน secret และ hash รหัสผ่านได้โดยไม่ต้องเริ่มใหม่ แต่ key ของ backup ยังมีได้ทีละตัว |
| 11.2.3 | 2 | ✅ | ใช้ HMAC-SHA256, AES-256-GCM, HKDF-SHA256: `core/src/runtime/crypto.ts`; secret ต้องยาว 32 ตัวขึ้นไป: `core/src/validate-config.ts` |
| 11.3.1 | 1 | ✅ | มีแต่ AES-256-GCM: `core/src/runtime/crypto.ts` (`aesGcmEncrypt`) |
| 11.3.2 | 1 | ✅ | AES-256-GCM กับ IV สุ่ม: `core/src/integrations.ts`, `core/src/backups.ts` |
| 11.3.3 | 2 | ✅ | GCM ตรวจความครบถ้วนของข้อมูลเมื่อถอดรหัส: `core/src/runtime/crypto.ts` (`aesGcmDecrypt`), `core/src/backups.ts` |
| 11.4.1 | 1 | ✅ | ใช้ SHA-256; SHA-1 มีเฉพาะที่โพรโทคอลบังคับหรือทำ ETag: `core/src/runtime/crypto.ts`, `core/src/rest/http-cache.ts` |
| 11.4.2 | 2 | ✅ | รหัสผ่านใช้ scrypt N=2^15, r=8, p=3: `core/src/auth/password.ts`; เทสต์ `core/test/auth-crypto.test.ts` |
| 11.4.3 | 2 | ✅ | ลายเซ็นยาวอย่างน้อย 128 บิต: `core/src/auth/tokens.ts`, `core/src/webhook-signature.ts`, `core/src/audit.ts` |
| 11.4.4 | 2 | ❌ | key ของ backup แปลงจากข้อความด้วย SHA-256 ครั้งเดียว จึงต้องใช้ค่าสุ่ม ดูหัวข้อ 5 |
| 11.5.1 | 2 | ❌ | token ทุกตัวมี 256 บิตจาก CSPRNG ยกเว้นรหัสกู้คืน (50 บิต จำกัดจำนวนครั้ง) และรหัสเริ่มต้นของ template Studio (96 บิต) |
| 11.6.1 | 2 | ➖ | ไม่สร้าง key คู่และไม่ลงลายเซ็นดิจิทัลเอง |

### V12 การสื่อสาร

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 12.1.1 | 1 | 🔧 | รุ่นของ TLS อยู่ที่ proxy หรือ host: `website/guide/deploy/vps.md` |
| 12.1.2 | 2 | 🔧 | ชุดรหัสของ TLS อยู่ที่ proxy หรือ host (คู่มือยังไม่พูดถึง) |
| 12.1.3 | 2 | ➖ | ไม่ใช้ mTLS |
| 12.2.1 | 1 | 🔧 | HTTPS ของผู้เข้าชมอยู่ที่ proxy: `website/guide/security.md`, `website/guide/deploy/docker.md` |
| 12.2.2 | 1 | 🔧 | certificate อยู่ที่ host; `website/guide/deploy/vps.md` ใช้ Caddy ซึ่งขอให้เอง |
| 12.3.1 | 2 | 🔧 | SMTP บังคับ STARTTLS แล้ว (`email-smtp/src/index.ts`); Postgres เตือนบน production เมื่อไม่เข้ารหัส (`db-postgres/src/tls.ts`) แต่ URL เป็นของผู้ deploy: `website/guide/databases.md` |
| 12.3.2 | 2 | 🔧 | HTTPS และ SMTP ตรวจ certificate เสมอ; Postgres เตือนเมื่อไม่ตรวจ ผู้ deploy ต้องใช้ `verify-full`: `db-postgres/src/tls.ts`, `website/guide/databases.md`; เทสต์ `db-postgres/test/tls.test.ts` |
| 12.3.3 | 2 | 🔧 | การเชื่อมระหว่าง proxy กับ instance เป็นของผู้ deploy (คู่มือหลายเครื่องยังไม่พูดถึง) |
| 12.3.4 | 2 | 🔧 | ใส่ CA ของตัวเองด้วย `ssl`: `db-postgres/src/index.ts`, `website/guide/databases.md` |

### V13 การตั้งค่า

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 13.1.1 | 2 | ❌ | ยังไม่มีตารางรวมทุกบริการที่ CMS ติดต่อออกไป |
| 13.2.1 | 2 | ❌ | ฐานข้อมูลและ S3 ใช้ credentials ระยะยาว ยังใช้ token ที่หมดอายุเองไม่ได้ |
| 13.2.2 | 2 | 🔧 | `website/guide/database-isolation.md` บอกวิธีใช้ role ที่อ่านเขียนข้อมูลได้อย่างเดียว; image รันเป็น node: `docker/Dockerfile` |
| 13.2.3 | 2 | ❌ | ไม่มีรหัสเริ่มต้นในแพ็กเกจ แต่ตัวอย่าง compose ในคู่มือใช้รหัสฐานข้อมูลที่เดาได้ (มีข้อความให้เปลี่ยน) |
| 13.2.4 | 2 | ✅ | ปลายทางมาจาก config หรือหน้า Integrations เท่านั้น host ภายในต้องอยู่ใน `integrationHosts`: `core/src/outgoing.ts`, `create-easy-cms/src/templates.ts`; เทสต์ `integration/test/connections.test.ts` ◇ |
| 13.2.5 | 2 | ❌ | ไม่มีรายการปลายทางที่อนุญาตในระดับ server และคู่มือยังไม่แนะนำ firewall ขาออก |
| 13.3.1 | 2 | ❌ | secret มาจาก environment และค่าที่เก็บถูกเข้ารหัส แต่คู่มือยังไม่แนะนำที่เก็บ secret และ template Next สร้างค่าสำรองเองเมื่อไม่ตั้ง (มีคำเตือน) |
| 13.3.2 | 2 | 🔧 | สิทธิ์อ่าน environment เป็นของผู้ deploy: `website/guide/deploy/vps.md`, `website/guide/deploy/docker.md` |
| 13.4.1 | 1 | 🔧 | แพ็กเกจและ image ไม่มี .git และ server ส่งเฉพาะไฟล์ของ admin: `admin/server/index.ts`; การ clone ลงโฟลเดอร์ของแอปเป็นของผู้ deploy |
| 13.4.2 | 2 | ❌ | รายละเอียด error ปิดเมื่อตั้ง NODE_ENV=production แต่ easy-cms serve ไม่เตือนเมื่อลืมตั้ง |
| 13.4.3 | 2 | ✅ | ไม่มีการแสดงรายชื่อไฟล์: `admin/server/index.ts` (`isFile`) |
| 13.4.4 | 2 | ✅ | TRACE ไม่ถูกตอบกลับ: `cli/src/serve.ts`, `next/src/index.ts` |
| 13.4.5 | 2 | ✅ | GraphiQL และ introspection ปิดบน production; `core/src/health.ts` บอกแค่สถานะ: `plugin-graphql/src/plugin.ts`, `website/guide/health-checks.md` |

### V14 การปกป้องข้อมูล

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 14.1.1 | 2 | ❌ | ยังไม่มีเอกสารจัดชั้นข้อมูลที่ CMS เก็บ |
| 14.1.2 | 2 | ❌ | ยังไม่มีเอกสารว่าข้อมูลแต่ละชั้นต้องปกป้องอย่างไร |
| 14.2.1 | 1 | ❌ | API key และ session ไม่อยู่ใน URL แต่ลิงก์ตั้งรหัสผ่านและลิงก์ preview มี token ที่อายุสั้นใน query string |
| 14.2.2 | 2 | ❌ | cache ของ core แยกคำขอที่ login แล้ว แต่คำตอบหนึ่งของ plugin nested-docs ยังไม่แยก |
| 14.2.3 | 2 | ❌ | สคริปต์สถิติยังไม่ข้ามหน้าที่มี token ใน URL |
| 14.2.4 | 2 | ❌ | วัดไม่ได้จนกว่าจะมีการจัดชั้นข้อมูล (V14.1.1) |
| 14.3.1 | 1 | ❌ | logout ล้าง cache และข้อมูลส่วนใหญ่ในเบราว์เซอร์ ยังเหลือรายการที่เลือกล่าสุดของ field เชื่อมโยง |
| 14.3.2 | 2 | ❌ | คำตอบของ API เป็น no-store แต่ไฟล์ส่วนตัว cache ในเบราว์เซอร์ได้ 5 นาที |
| 14.3.3 | 2 | ❌ | ไม่เก็บรหัสผ่านหรือ token แต่ฉบับร่างที่ยังไม่บันทึกอยู่ใน localStorage จนกว่าจะบันทึกหรือ logout |

### V15 การเขียนโค้ดและสถาปัตยกรรม

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 15.1.1 | 1 | ❌ | SECURITY.md บอกเวลาแก้ช่องโหว่ของเราแล้ว ยังไม่บอกเวลาอัปเดต dependency ตามความรุนแรง |
| 15.1.2 | 2 | ❌ | มี lockfile และ provenance แต่ยังไม่มี SBOM |
| 15.1.3 | 2 | ❌ | ยังไม่มีหน้าที่รวมงานหนัก (export, sitemap, ย่อรูป) พร้อมเพดานและวิธีรับมือ |
| 15.2.1 | 1 | ❌ | ตัดสินไม่ได้จนกว่าจะกำหนดเวลาใน V15.1.1 |
| 15.2.2 | 2 | ✅ | จำกัดขนาด body และ query, ตรวจสิทธิ์ก่อนอ่านไฟล์, จำ sitemap ไว้: `core/src/rest/handler.ts` (`readBody`), `core/src/rest/query.ts`, `plugin-graphql/src/limits.ts`, `plugin-seo/src/plugin.ts`; เทสต์ `integration/test/hardening.test.ts` ◇ |
| 15.2.3 | 2 | ✅ | แพ็กเกจมีเฉพาะไฟล์ที่ build แล้ว (`core/package.json`) และรายละเอียด error ปิดบน production: `core/src/rest/handler.ts`; เทสต์ `integration/test/rest.test.ts` |
| 15.3.1 | 1 | ✅ | ตัด field ที่ซ่อนหรือไม่มีสิทธิ์ออกทุกครั้งที่อ่าน: `core/src/access-control.ts`; เทสต์ `integration/test/access.test.ts` |
| 15.3.2 | 2 | ❌ | ที่อยู่ที่พิมพ์ใน admin ตรวจทุก redirect แล้ว แต่ webhook และบริการที่ตั้งใน config ยังตาม redirect ตามค่าเริ่มต้น |
| 15.3.3 | 2 | ✅ | ตัด field ที่ผู้เรียกตั้งไม่ได้ รวมถึงตอนอัปโหลด: `core/src/local-api.ts`; เทสต์ `integration/test/hardening.test.ts`, `integration/test/access.test.ts` |
| 15.3.4 | 2 | ✅ | IP มาจาก socket หรือค่าสุดท้ายของ X-Forwarded-For เมื่อเปิด `trustProxy`: `core/src/framework.ts`; เทสต์ `core/test/platform-ip.test.ts` |
| 15.3.5 | 2 | ✅ | ตรวจชนิดอย่างเข้ม: `core/src/document.ts`, `core/src/rest/query.ts`; เทสต์ `core/test/document.test.ts` |
| 15.3.6 | 2 | ✅ | query สร้างบน `Object.create(null)`: `core/src/rest/query.ts`; เทสต์ `core/test/rest-query.test.ts` |
| 15.3.7 | 2 | ✅ | อ่าน query, body และ cookie แยกกัน และปฏิเสธพารามิเตอร์ที่ขัดกัน: `core/src/rest/query.ts`; เทสต์ `core/test/rest-query.test.ts` |

### V16 Log และ error

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 16.1.1 | 2 | ❌ | log แต่ละชนิดมีคู่มือของตัวเอง ยังไม่มีตารางรวมว่าเก็บอะไร ที่ไหน นานเท่าใด |
| 16.2.1 | 2 | ❌ | audit log และ log แบบ JSON มีข้อมูลครบ แต่รูปแบบเริ่มต้นมีแค่ข้อความ |
| 16.2.2 | 2 | ❌ | เวลาเป็น UTC ใน audit log และ JSON แต่รูปแบบเริ่มต้นไม่มีเวลา |
| 16.2.3 | 2 | ✅ | log ออกที่ stdout, stderr และตาราง audit-logs ซึ่งมีในคู่มือ: `core/src/logger.ts`, `website/guide/audit-log.md`, `website/guide/observability.md` |
| 16.2.4 | 2 | ❌ | JSON ที่เชื่อมกับเลขคำขอได้ต้องเปิดเอง |
| 16.2.5 | 2 | ❌ | log ตัดค่าใน query ที่ล้มเหลวออกแล้ว แต่ audit log ยังเก็บค่าที่กรอกใน action ที่เขียนเองทั้งหมด |
| 16.3.1 | 2 | ✅ | บันทึกทั้งสำเร็จและไม่สำเร็จ รวมถึง API key ที่ใช้ไม่ได้ และเมื่อปิด audit log ยังลง log ของ server: `core/src/audit.ts` (`SIGN_INS`, `SIGN_IN_FAILURES`), `core/src/rest/handler.ts`; เทสต์ `integration/test/audit.test.ts` |
| 16.3.2 | 2 | ❌ | การถูกปฏิเสธสิทธิ์เห็นได้เฉพาะเมื่อเปิด log แบบ JSON |
| 16.3.3 | 2 | ❌ | การถูกปฏิเสธเพราะ CSRF, rate limit หรือระบบกันสแปมยังไม่ถูกบันทึกเป็นเหตุการณ์ |
| 16.3.4 | 2 | ✅ | error ที่ไม่คาดคิดบันทึกพร้อม stack และสาเหตุ: `core/src/rest/handler.ts`, `core/src/logger.ts`, `core/src/webhooks.ts` |
| 16.4.1 | 2 | ❌ | JSON และ CSV encode แล้ว แต่รูปแบบเริ่มต้นยังไม่ encode ข้อความ |
| 16.4.2 | 2 | ✅ | audit log ไม่มีทางแก้ผ่าน API และลงลายเซ็นทุกรายการ: `core/src/audit.ts`; เทสต์ `integration/test/audit.test.ts` |
| 16.4.3 | 2 | ❌ | log ของ server ส่งต่อได้ แต่ audit log อยู่ในฐานข้อมูลของแอปเท่านั้น |
| 16.5.1 | 2 | ❌ | REST และ GraphQL ตอบข้อความกลางบน production แต่ plugin MCP ยังส่งข้อความ error จริงให้ผู้ถือ API key |
| 16.5.2 | 2 | ❌ | การเรียกบริการส่วนใหญ่มีเวลาจำกัด ยังขาดที่ผู้ให้บริการอีเมลและ GitHub |
| 16.5.3 | 2 | ✅ | เกิด error แล้วหยุด ไม่ปล่อยผ่าน: `plugin-ecommerce/src/shop.ts`, `core/src/spam.ts`, `core/src/rate-limit.ts` |

### V17 WebRTC

| ข้อ | ระดับ | ผล | หลักฐานหรือสิ่งที่ขาด |
|---|:-:|:-:|---|
| 17.1.1 | 2 | ➖ | ไม่มี WebRTC |
| 17.2.1 | 2 | ➖ | ไม่มี WebRTC |
| 17.2.2 | 2 | ➖ | ไม่มี WebRTC |
| 17.2.3 | 2 | ➖ | ไม่มี WebRTC |
| 17.2.4 | 2 | ➖ | ไม่มี WebRTC |
| 17.3.1 | 2 | ➖ | ไม่มี WebRTC |
| 17.3.2 | 2 | ➖ | ไม่มี WebRTC |

## 7. ยังไม่ได้ตรวจ

- pentest หรือการตรวจจากภายนอก
- SSO และกลุ่มผู้ใช้กับ Microsoft Entra ID จริง ([#164](https://github.com/maritonx/easy-cms/issues/164))
- ช่องโหว่ของ dependency เทียบทีละเวอร์ชัน (มี Dependabot และ CodeQL ใน CI)
- ข้อของ ASVS ระดับ 3

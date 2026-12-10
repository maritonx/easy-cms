# ADR-0079: นับยอดอ่านของเนื้อหา (views) ใน `@easy-cms/plugin-analytics`

- **สถานะ:** Accepted
- **วันที่:** 2026-12-10
- **เกี่ยวข้อง:** [ADR-0073](0073-analytics-and-consent.md) (analytics และความยินยอม), [ADR-0018](0018-plugin-endpoints-admin-components.md) (endpoint และ component ของ plugin),
  [ADR-0030](0030-plugin-pages-and-dashboard.md) (หน้าและ dashboard ของ plugin), [ADR-0078](0078-admin-for-every-system.md) (dashboard ที่จัดใน config)

## บริบท

- ผู้ใช้อยากรู้ว่าบทความหรือหน้าไหนมีคนอ่าน และอยากแสดงยอดอ่านบนหน้าเว็บ ("1.2k views") ตอนนี้ต้องพึ่ง GA หรือ Umami
  ซึ่งดึงตัวเลขกลับมาแสดงในหน้าเว็บหรือใน admin ไม่ได้
- plugin-analytics ([ADR-0073](0073-analytics-and-consent.md)) ทำ GTM, consent และ event ของ GA4 แต่ไม่มีการนับ page view ฝั่ง CMS:
  `analytics-hits` เป็นคิวส่งคำสั่งซื้อไป Google เท่านั้น
- เครื่องมือที่ใช้ cookie ต้องขอความยินยอมก่อน (PDPA, EU) ตัวเลขจึงหายไปมาก ตัวนับที่ไม่ใช้ cookie และไม่เก็บข้อมูลส่วนบุคคลไม่ต้องขอ
- เว็บของผู้ใช้ส่วนใหญ่ cache หน้าไว้ (CDN, ISR, static) การนับตอน render ฝั่ง server จึงตกหล่น และนับบอตกับ prefetch ปนมา
- easycms.dev เป็นผู้ใช้รายแรก บล็อกใช้ Umami อยู่แต่อ่านตัวเลขกลับมาไม่ได้
- ตกลงกัน 2026-12-10 (grill)

## การตัดสินใจ

- **อยู่ใน `@easy-cms/plugin-analytics` ไม่ใช่ plugin ใหม่, experimental:** ใช้ `/analytics.js` ที่ Next.js (`<EasyAnalytics />`) และ Nuxt
  แทรกอยู่แล้ว และใช้กฎ "ไม่ทำงานใน admin และ preview" ของ [ADR-0073](0073-analytics-and-consent.md) ได้เลย
  - เปิดรายคอลเลกชัน: `analyticsPlugin({ views: { collections: ['posts'] } })` ไม่มี collection ไหนถูกนับโดยไม่ได้เลือก
  - GTM และ consent banner เป็นตัวเลือก ใช้แค่ views ได้โดยไม่ต้องมี GTM ID
- **นับจาก beacon ฝั่งเบราว์เซอร์ ไม่นับตอน render:** หน้าเว็บบอกเองว่ากำลังแสดง document ไหน
  - Next.js: `<EasyView collection="posts" id={post.id} locale="th" />` นับอีกครั้งเมื่อการเปลี่ยนหน้าแบบ SPA แสดง document อื่น
    ซึ่ง render `<span hidden data-easy-view="posts:<id>">` ใช้ได้ใน server component
  - Nuxt และ frontend อื่น: ใส่ element เดียวกันเอง (`data-easy-view`, `data-easy-view-locale`)
    `analytics.js` อ่านตอนโหลดและเฝ้าดูการเปลี่ยนแปลงด้วย `MutationObserver` จึงไม่ต้องมี composable แยก
  - ส่งด้วย `fetch` (`keepalive`, `credentials: 'omit'`, `text/plain` ไม่มี CORS preflight) ไปที่ `POST /analytics/view`
  - ไม่แปลง URL กลับเป็น document จาก `preview` ของ collection: ทำย้อนกลับได้ไม่แน่นอน และไม่ใช่ทุก collection มี `preview`
- **ไม่ใช้ cookie, ไม่ต้องรอ consent:** beacon ทำงานแม้ผู้ใช้ปฏิเสธหมวดวิเคราะห์ เพราะไม่เก็บอะไรที่ระบุตัวคนได้
  - ผู้อ่านแยกด้วย HMAC ของ IP + user-agent + salt สุ่มรายวัน salt อยู่ในฐานข้อมูลและถูกลบเมื่อพ้นวัน
    เมื่อ salt หายแล้ว hash ของวันนั้นย้อนกลับหาคนไม่ได้แม้มี secret ของระบบ
  - ไม่เก็บ IP และ user-agent
- **ตัวเลขที่เก็บ: views และ daily unique visitors**
  - **view:** คนเดิมเปิด document เดิมซ้ำภายใน 30 นาทีนับครั้งเดียว
  - **unique:** แยกคนได้เฉพาะภายในวันเดียวกัน (salt เปลี่ยนทุกวัน) ยอดหลายวันคือผลรวมรายวัน ซึ่งสูงกว่าจำนวนคนจริง
    UI เรียกว่า "Daily unique visitors" และบอกว่าเป็นผลรวมรายวัน ไม่ยืดอายุ salt เพื่อให้ได้ unique รายเดือน
    เพราะจะติดตามคนได้นานขึ้น
- **ไม่นับ:**
  - บอตที่ระบุได้จาก user-agent (รายการ regex ใน plugin เอง ไม่เพิ่ม dependency) และ `navigator.webdriver`
  - request ที่ไม่ได้มาจาก beacon: ต้องรัน JS ซึ่งกันบอตได้ส่วนใหญ่
  - admin, live preview และหน้าที่มี `?preview=` (ตาม [ADR-0073](0073-analytics-and-consent.md))
  - คนที่ล็อกอิน admin อยู่บนเว็บเดียวกัน: script เห็น cookie `ecms-csrf` แล้วไม่ส่ง
    (API คนละโดเมนกับหน้าเว็บมองไม่เห็น cookie นี้ จึงยังนับ)
  - เกิน rate limit ต่อ IP (ค่าเริ่มต้น 60 ครั้งต่อนาที ปรับได้) นับในหน่วยความจำต่อ process ด้วย key จาก
    `rateKeys` จึงไม่เก็บ IP และไม่เขียนฐานข้อมูล หลาย server จะหลวมกว่าเล็กน้อย
- **ไม่รู้ IP (หลัง proxy โดยไม่ได้ตั้ง `trustProxy`):** ยังนับ views แต่ไม่นับ unique และไม่จำกัดต่อ IP
  admin แสดงคำเตือนพร้อมวิธีตั้งค่าแบบที่ form-builder ทำ ไม่ใช้ค่าอื่นแทน IP เพราะ unique จะผิดจนใช้ไม่ได้
- **การเก็บ:** collection ซ่อนสามชุด (`access` เป็น `false` ทั้งหมด แบบ `analytics-hits`) ทำงานได้กับ SQLite/Turso และ Postgres
  - **`analytics-views`:** หนึ่งแถวต่อ collection + document + locale + วัน มี `views` และ `uniques` เก็บตลอด
    และอีกหนึ่งแถวต่อ document + locale ที่ `day` เป็น `*` เป็นยอดสะสม เพื่อไม่ต้องรวมทุกวันทุกครั้ง
    (`aggregate` ยังทำ group-by ไม่ได้) ไม่มีข้อมูลส่วนบุคคล
  - **`analytics-visitors`:** hash ต่อผู้อ่าน + document ใช้ตัดซ้ำ 30 นาทีและนับ unique
  - **`analytics-salts`:** salt สุ่มของแต่ละวัน
  - job `analytics:views` (ทุก 10 นาที) ลบ hash และ salt ของวันก่อน ๆ salt เปลี่ยนตอนเที่ยงคืนของ `timeZone`
    การเปิดซ้ำข้ามเที่ยงคืนจึงนับใหม่
- **วันตัดตาม `views.timeZone` (ชื่อ IANA เช่น `Asia/Bangkok`, ค่าเริ่มต้น `UTC`):** ทั้งวันของยอดรายวัน
  วันในกราฟของ admin และการเปลี่ยน salt ถ้าตัดที่ UTC เที่ยงคืนจะตรงกับ 07:00 น. ของไทย คนอ่านตอนตีสองจะไปอยู่วันก่อน
  - ไม่ตัดตามเขตเวลาของเบราว์เซอร์ผู้ดู: ต้องเก็บรายชั่วโมงแทน ตารางใหญ่ขึ้น 24 เท่า
  - ชื่อที่ไม่ใช่เขตเวลาทำให้ config ล้มตั้งแต่ตอนโหลด
  - ตั้งก่อนมีข้อมูล: เปลี่ยนทีหลัง วันก่อนและหลังการเปลี่ยนตัดคนละเวลา (ไม่แปลงย้อนหลัง)
  - วันในช่วงที่เลือกนับเป็นวันตามปฏิทิน ไม่ใช่ทีละ 24 ชั่วโมง จึงไม่ซ้ำหรือหายตอนเปลี่ยนเวลาฤดูร้อน
  - ไม่เก็บ event รายครั้ง
- **ยอดบน document: field `views` ที่ job เขียน ไม่ใช่ทุก hit**
  - plugin เพิ่ม field `views` (number, อ่านอย่างเดียวใน admin) ให้ collection ที่เลือก
  - job ทุก 10 นาทีรวมยอดสะสมทุก locale แล้วทำให้ field เท่ากับยอดนั้น (อ่านค่าปัจจุบัน แล้ว `cms.increment`
    ด้วยผลต่าง) ไม่ใช่บวกยอดใหม่ทับไปเรื่อย ๆ: ถ้าค่าถูกทับ (เช่นตอน publish draft หรือ restore version ที่มีค่าเก่า)
    รอบถัดไปจะซ่อมให้เอง
  - `cms.increment` เป็นคำสั่งเดียวระดับฐานข้อมูล: ไม่เรียก hook, ไม่สร้าง version, ไม่เปลี่ยน `updatedAt`
    และไม่ล้าง cache ของ document (ไม่ใช้ `cms.db.update` เพราะเขียนทับทั้ง document)
  - field มี `access` create/update เป็น `false` editor และ API แก้ไม่ได้
    ยอดในหน้าที่ cache ไว้จะค้างจนกว่า cache จะหมดอายุ
  - ไม่เขียนทุก hit เพื่อไม่ให้ cache ถูกล้างบ่อยและไม่แย่งเขียนแถวเดียวกัน
- **ยอดสดสำหรับเว็บ static: `GET /analytics/views?collection=posts&ids=…`**
  - คืนเฉพาะ document ที่ผู้เรียกอ่านได้ตาม `access.read` ของ collection ไม่บอกว่ามี draft
  - ไม่เกิน 100 id ต่อครั้ง และตอบพร้อม `Cache-Control` 60 วินาที
- **การแสดงผลสาธารณะเป็นของหน้าเว็บ:** plugin ให้ตัวเลขและ `formatViews()` (`1.2K`) ไม่ให้ component แสดงผล
  - ยอดสาธารณะคือ views รวมทุก locale ไม่แสดง unique
  - เกณฑ์ขั้นต่ำ (`views.publicMin`, ค่าเริ่มต้น 0) ต่ำกว่านั้น endpoint คืน `null` ให้หน้าเว็บซ่อนตัวเลข
- **ภาษา:** collection ที่ `localized` เก็บ locale เป็นมิติหนึ่งของยอดรายวัน admin แยกดูได้
  เว็บที่แยกแต่ละภาษาเป็นคนละ document (เช่น easycms.dev) ได้ยอดแยกต่อ document ไม่มีการโยงคำแปล
- **admin (รุ่นแรก):**
  - widget บน dashboard: document ยอดนิยม 7 หรือ 30 วัน และยอดรวมทั้งเว็บ
  - ในคอลัมน์ข้างของหน้าแก้ไข: field `views` แสดงเป็น `<ecms-views-panel>` (ยอดสะสม, กราฟรายวัน 30 วัน,
    unique รายวัน และแยก locale)
  - ทั้งสองอ่าน `GET /analytics/views/stats.json` (ต้องล็อกอิน ไม่ใช่ member และเห็นเฉพาะ document ที่อ่านได้)
  - คอลัมน์ Views ในตารางรายการ
  - ใครเห็นตั้งด้วย `views.roles` ค่าเริ่มต้นคือทุกคนที่อ่าน collection นั้นใน admin ได้

## ผลที่ตามมา

- ผู้ใช้ต้องรัน `easy-cms migrate:create` และ `migrate` หลังเปิดใช้ (collection ซ่อนสามชุดและ field `views`)
- เว็บหลัง reverse proxy ต้องตั้ง `trustProxy` ไม่อย่างนั้นได้แค่ views
- หน้าเว็บต้องใส่ `<EasyView>` (หรือ attribute) ในหน้าที่ต้องการนับ การติดตั้ง plugin อย่างเดียวยังไม่นับ
- ใช้แค่ views โดยไม่มี GTM: ตั้ง `defaults: { banner: false }` ไม่อย่างนั้น banner ยังขึ้นตามค่าเดิมของ ADR-0073
- endpoint `POST /analytics/view` เปิดให้ทุกคนเรียกได้: กันด้วย rate limit, ตัดซ้ำ 30 นาที และกรองบอต
  แต่ผู้ที่มี IP จำนวนมากยังปั่นยอดได้บ้าง
- unique ข้ามวันไม่ใช่จำนวนคนจริง เป็นข้อจำกัดที่ยอมรับเพื่อไม่ต้องขอ consent
- ยังไม่ทำ: หน้า Analytics เต็มหน้า (เลือกช่วงวัน, export CSV), referrer, อัตราการอ่านจนจบ, การรวมยอดของคำแปลที่เป็นคนละ document
- experimental: ชื่อ option, endpoint และ component เปลี่ยนได้ในรุ่น minor จนกว่าจะประกาศ stable

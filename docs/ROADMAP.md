# Easy CMS — Roadmap

- **สถานะ:** Accepted
- **วันที่:** 2026-10-09, แผน 1.x เพิ่มเมื่อ 2026-10-18
- **เวอร์ชันปัจจุบัน:** 1.2.0
- **เป้าหมาย 1.0:** 1.0.0 วันที่ 2026-12-15 — **ออกแล้ว 2026-10-17** (RC 1.0.0-rc.0 วันเดียวกัน)
- **เป้าหมาย 1.x:** open source ที่องค์กร self-host ได้อย่างมั่นใจ ดู [1.x](#one-x)
- **เป้าหมาย 2.0:** 2027-05-04 รุ่นเก็บกวาด ไม่ใช่รุ่นฟีเจอร์ ดู [2.0](#two-zero)
- **ตำแหน่งและ roadmap หกระดับ:** TypeScript backend ครบในตัวพร้อม admin ดู [ADR-0069](adr/0069-typescript-backend-six-levels.md) และ roadmap บนเว็บ [easycms.dev/roadmap](https://easycms.dev/roadmap)
- **Escape hatches:** ทุกอย่างที่ Easy CMS ทำให้ dev เขียนเองได้ ทางที่ข้ามกฎสิทธิ์ต้องเห็นในโค้ด ดู [ADR-0072](adr/0072-escape-hatches.md) และ [M15](#m15)
- **Studio:** `studio.easycms.dev` เขียน config แล้วเห็นหน้า admin ในเบราว์เซอร์ ไม่ต้องติดตั้ง ดู [ADR-0074](adr/0074-studio.md) และ [M16](#m16)
- **Business engine:** computed fields, state machine, task queue และ durable workflows แบบ code-first ดู [ADR-0075](adr/0075-computed-fields.md), [ADR-0076](adr/0076-state-machine.md), [ADR-0077](adr/0077-task-queue-and-durable-workflows.md) และ [M17](#m17)
- **Admin for every system:** หน้า admin ที่อ่านเป็นระบบที่มันรัน (CRM, จองคิว, ร้านค้า) ไม่ใช่ CMS: คำเป็นกลาง, `$me`/`$today` ใน `where`, dashboard ที่จัดใน config ดู [ADR-0078](adr/0078-admin-for-every-system.md) และ [M18](#m18)
- **ติดตามงาน:** GitHub Milestones ของ `maritonx/easy-cms` (หนึ่ง issue ต่อหนึ่งงาน, issue เขียนเป็นภาษาอังกฤษ)
- **การออกเวอร์ชันใน 1.x:** ออกทันทีที่ merge (บั๊กเป็น patch, ฟีเจอร์เป็น minor) milestone ของ 1.x จึงตั้งชื่อตามหัวข้อ ไม่ผูกกับเลขเวอร์ชัน (ตกลง 2026-10-18)

---

## 1. 1.0 หมายถึงอะไร

1.0 คือ **เวอร์ชันแรกที่พร้อมใช้งานจริง** ไม่ใช่เวอร์ชันที่ฟีเจอร์ครบ
งานก่อน 1.0 จึงเป็นเรื่องความเสถียร ความน่าเชื่อถือ และการอัปเกรดได้ ไม่เพิ่มฟีเจอร์ใหม่

ตั้งแต่ 1.0:

- **API ที่ล็อกแล้ว:** config (`defineConfig`, collections, globals, fields, access, hooks), Local API, REST, GraphQL,
  สัญญาของ plugin ทั้งฝั่ง server (`definePlugin`, `apiVersion: 1`) และฝั่ง admin (`API_VERSION = 1`), props ของ field component
- **Breaking change** ทำได้เฉพาะใน major พร้อมคู่มืออัปเกรด
- **Deprecation:** API ที่เลิกใช้ยังทำงานได้และเตือนใน log จนถึง major ถัดไป (เตือนอย่างน้อย 1 minor ก่อนถอด)
- **อัปเกรดจาก 0.x:** migration อัตโนมัติ มีการทดสอบกับฐานข้อมูลของ 0.x รุ่นเก่า
- **Experimental:** `@easy-cms/plugin-ecommerce`, `@easy-cms/plugin-graphql`, `@easy-cms/plugin-mcp` ได้เลข 1.0 เหมือนแพ็กเกจอื่น
  (fixed group) แต่ยังเปลี่ยนแบบ breaking ใน minor ได้ จนกว่าจะประกาศว่าเสถียร
  ก่อน RC ทั้งสามต้องพร้อมใช้ใน production (ทดสอบกับบริการหรือ client จริง, dependency ภายนอกถูก pin)
  แต่ยังติดป้ายไว้ ถอดป้ายใน 1.x ตามเกณฑ์ใน [#122](https://github.com/maritonx/easy-cms/issues/122)
  ลำดับที่จะถอดป้าย: MCP และ GraphQL → ecommerce → analytics ดู [Stable plugins](#stable-plugins)
- **การซัพพอร์ต:** 0.x หยุดซัพพอร์ตเมื่อ 1.0 ออก, แก้ช่องโหว่ใน minor ล่าสุดของ 1.x,
  เมื่อมี 2.0 แล้ว 1.x ได้แพตช์ความปลอดภัยอีก 6 เดือน

**Feature freeze:** ตั้งแต่วันนี้ถึง 1.0 รับเฉพาะการแก้บั๊ก งานใน milestone และการปรับ API ในเฟส 0.60
ไอเดียใหม่ใส่ใน [milestone ของ 1.x](#m5) หรือ [หลัง 1.0](#later)

---

## 2. Milestones

| Milestone | ครบกำหนด | เป้าหมาย |
|---|---|---|
| [`Hardening`](https://github.com/maritonx/easy-cms/milestone/1) | 2026-10-30 | ทดสอบกับบริการจริง, ความปลอดภัย, release ที่ปลอดภัย |
| [`API freeze`](https://github.com/maritonx/easy-cms/milestone/2) | 2026-11-20 | ทบทวนและล็อก API, ทดสอบการอัปเกรด, นโยบายเวอร์ชัน |
| [`1.0.0-rc`](https://github.com/maritonx/easy-cms/milestone/3) | 2026-12-01 | RC, เอกสารเริ่มต้นและอัปเกรด, รับเฉพาะการแก้บั๊ก |
| [`1.0.0`](https://github.com/maritonx/easy-cms/milestone/4) | 2026-12-15 | ออก 1.0 และประกาศ |
| [`Multi-instance & operations`](https://github.com/maritonx/easy-cms/milestone/5) | — | Hardening: หลาย instance ปลอดภัย, ดูแลระบบได้, เครื่องมือความปลอดภัย |
| [`Security & identity`](https://github.com/maritonx/easy-cms/milestone/6) | — | ความปลอดภัยและ identity |
| [`Scale (1M documents)`](https://github.com/maritonx/easy-cms/milestone/7) | — | performance ที่ 1M เอกสาร (ปิดแล้ว 2026-10-29) |
| [`Admin lists & shop`](https://github.com/maritonx/easy-cms/milestone/8) | — | รายการใน admin (saved views, ตัวกรอง, CSV) และ Omise |
| [`Fields & editor`](https://github.com/maritonx/easy-cms/milestone/10) | — | ui field, ลิงก์และ block ใน rich text, relationship ไปหลาย collection (ทำก่อนส่วนที่เหลือของ M8 และ M9) |
| [`Edge reads`](https://github.com/maritonx/easy-cms/milestone/11) | — | อ่านเนื้อหาจาก edge runtime ด้วย `@easy-cms/core/client` ตัว CMS ยังอยู่บน Node.js |
| [`Integrations & social`](https://github.com/maritonx/easy-cms/milestone/9) | — | หน้า Integrations ให้ plugin เชื่อมกับผู้ให้บริการภายนอก, โพสไปหลายช่องทาง และแจ้งเตือนผู้ดูแลทาง Telegram |
| [`AI`](https://github.com/maritonx/easy-cms/milestone/12) | — | เชื่อม Claude, GPT, Gemini ในหน้า Integrations และใช้ใน admin: alt text, SEO, แปลภาษา |
| [`Apps`](https://github.com/maritonx/easy-cms/milestone/13) | — | application engine แบบ code-first ([ADR-0065](adr/0065-code-first-application-engine.md)): custom actions, view ของตัวเอง, Kanban, ธีม, พื้นที่ฟอร์ม, template CRM และ Booking |
| `Studio` | — | `studio.easycms.dev`: เขียน config แล้วเห็นหน้า admin ในเบราว์เซอร์ แชร์ลิงก์ และ export เป็นโปรเจกต์ ([ADR-0074](adr/0074-studio.md)) |
| [`Admin for every system`](https://github.com/maritonx/easy-cms/milestone/17) | — | หน้า admin ที่เข้ากับทุกระบบ: คำเป็นกลาง, ตัวแทนค่าใน `where`, dashboard และหน้าแรกจาก config, template CRM และ Booking ([ADR-0078](adr/0078-admin-for-every-system.md)) |

### Labels

`area:core`, `area:admin`, `area:adapters`, `area:plugins`, `area:release`, `area:docs`, `area:security`, `area:studio`
และ `release-blocker` (ต้องเสร็จก่อนออกเวอร์ชันของ milestone นั้น)

---

### M1 — `Hardening` (2026-10-30) {#m1}

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#66](https://github.com/maritonx/easy-cms/issues/66) | Refuse to publish a package that still has `workspace:` ranges | area:release, release-blocker | `prepublishOnly` (หรือ `prepack`) ของทุกแพ็กเกจล้มเมื่อ `package.json` ที่จะ pack มี `workspace:`; `changeset publish` ใน CI ยังผ่าน |
| [#67](https://github.com/maritonx/easy-cms/issues/67) | Test single sign-on against a real Google OAuth client | area:security | login, ผูกบัญชี, `auth.password: false` ผ่านกับ Google จริงตาม `website/guide/sso.md`; แก้เอกสารถ้าขั้นตอนไม่ตรง |
| [#68](https://github.com/maritonx/easy-cms/issues/68) | Test direct uploads to a real Vercel Blob store | area:plugins | อัปโหลดไฟล์ใหญ่จาก admin ผ่าน Vercel Blob จริง, ไฟล์ส่วนตัวและลิงก์ที่เซ็นทำงาน |
| [#69](https://github.com/maritonx/easy-cms/issues/69) | Test the shop end to end with Stripe in test mode | area:plugins | `examples/shop`: ตะกร้า → Checkout → webhook → order paid, ตัดสต็อก, อีเมล |
| [#70](https://github.com/maritonx/easy-cms/issues/70) | Ubuntu canary (2026-10-20) | area:release | ติดตั้งและรันตาม Getting started บน Ubuntu ผ่าน หรือมี issue ของสิ่งที่พัง |
| [#71](https://github.com/maritonx/easy-cms/issues/71) | Security self-review against OWASP ASVS level 1 | area:security, release-blocker | ไล่ checklist ครบ, ข้อที่ไม่ผ่านแก้แล้วหรือมี issue, ผลบันทึกใน `docs/` |
| [#72](https://github.com/maritonx/easy-cms/issues/72) | Clear `pnpm audit` findings | area:security | ไม่มี high/critical ใน dependency ที่ติดไปกับแพ็กเกจที่ publish |
| [#73](https://github.com/maritonx/easy-cms/issues/73) | A working private channel for reporting vulnerabilities | area:security, area:docs | `SECURITY.md` ชี้ไปที่ GitHub private vulnerability reporting (เจ้าของ repo เปิดใน Settings เอง) และบอกระยะเวลาตอบกลับ |
| [#113](https://github.com/maritonx/easy-cms/issues/113) | Pin the Stripe API version and cap the stripe peer range | area:plugins, release-blocker | adapter ส่ง `apiVersion` คงที่, peer `stripe` มีเพดานบน, เทสกับ major ต่ำสุดและสูงสุดที่รองรับ |
| [#114](https://github.com/maritonx/easy-cms/issues/114) | Test the GraphQL plugin against graphql 16 and 17 | area:plugins, release-blocker | CI รันเทสของ plugin กับ graphql 16 และ 17 |
| [#115](https://github.com/maritonx/easy-cms/issues/115) | Test the MCP server through the real MCP SDK client, every tool | area:plugins, release-blocker | เทสต่อผ่าน client ของ `@modelcontextprotocol/sdk` และเรียกครบทุก tool |
| [#128](https://github.com/maritonx/easy-cms/issues/128) | Run the Nuxt e2e suite against a production build | area:release | e2e ของ Nuxt รันจาก production build พร้อม migration, retry รายงานข้อที่ล้มจริง, ผ่านโดยไม่ต้อง retry |

### M2 — `API freeze` (2026-11-20) {#m2}

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#74](https://github.com/maritonx/easy-cms/issues/74) | Review the public API before freezing it | area:core, release-blocker | ไล่ config, Local API, REST, GraphQL, props ของ admin component และ field type: ชื่อสอดคล้องกัน, ไม่มีของที่ไม่ตั้งใจให้เป็น public ใน exports; ทุกการเปลี่ยนอยู่ใน changeset ของ 0.60 |
| [#75](https://github.com/maritonx/easy-cms/issues/75) | Plugin contract version on the server (`definePlugin({ apiVersion: 1 })`) | area:core, area:plugins | ไม่บังคับ; ถ้าเลขไม่ตรงกับที่ core รองรับ core หยุดตอนเริ่มพร้อมข้อความว่าต้องอัปเกรดอะไร; plugin ใน repo ประกาศ `apiVersion: 1` |
| [#76](https://github.com/maritonx/easy-cms/issues/76) | Upgrade test: databases from older 0.x releases migrate to the current version | area:core, release-blocker | test อัตโนมัติใน CI สร้างฐานข้อมูลด้วย 0.x รุ่นเก่า (SQLite และ Postgres) แล้ว migrate ขึ้นเวอร์ชันปัจจุบัน ข้อมูล, versions, media ครบ |
| [#77](https://github.com/maritonx/easy-cms/issues/77) | Versioning and deprecation policy page, and a helper that warns once | area:docs, area:core | หน้าแยกในเอกสาร (ย้ายจาก Backups & upgrades) + helper ใน core ที่เตือนครั้งเดียวต่อ process เมื่อใช้ API ที่ deprecate |
| [#78](https://github.com/maritonx/easy-cms/issues/78) | Mark the ecommerce, GraphQL and MCP plugins as experimental | area:docs, area:plugins | README และหน้าเอกสารของทั้งสามมีป้าย experimental และอธิบายว่ายกเว้นจากสัญญาความเสถียร |

### M3 — `1.0.0-rc` (2026-12-01) {#m3}

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#79](https://github.com/maritonx/easy-cms/issues/79) | Enter changesets pre mode and release 1.0.0-rc.0 | area:release, release-blocker | `changeset pre enter rc`, ทุกแพ็กเกจออก `1.0.0-rc.0` ด้วย dist-tag `rc` (ไม่แตะ `latest`), template ของปุ่ม Deploy ยังใช้เวอร์ชันเสถียร |
| [#80](https://github.com/maritonx/easy-cms/issues/80) | Run Getting started from scratch on a clean machine: Next.js, Nuxt, standalone | area:docs, release-blocker | ทำตามเอกสารคำต่อคำกับ RC ได้ทั้งสามแบบโดยไม่ต้องเดา; แก้เอกสารที่ไม่ตรง |
| [#81](https://github.com/maritonx/easy-cms/issues/81) | Upgrade guide from 0.x to 1.0 | area:docs, release-blocker | หน้าในเอกสาร (EN/TH): สิ่งที่เปลี่ยนใน 0.60, ขั้นตอน backup → อัปเกรด → migrate |
| [#82](https://github.com/maritonx/easy-cms/issues/82) | Smoke-test `create-easy-cms` against the RC with npm, pnpm, Yarn and Bun | area:release | smoke test ที่มีอยู่รันกับ `@rc` ผ่านทั้งสี่ตัว |
| [#116](https://github.com/maritonx/easy-cms/issues/116) | Automated end-to-end test of the Stripe webhook | area:plugins | e2e ส่ง event ที่เซ็นถูกต้อง → order paid, ตัดสต็อก, ส่งซ้ำไม่เปลี่ยนอะไร |
| [#117](https://github.com/maritonx/easy-cms/issues/117) | Test the React and Vue shop hooks | area:plugins | เทส hook ของตะกร้าและ checkout ทั้ง React และ Vue |
| [#118](https://github.com/maritonx/easy-cms/issues/118) | Review the PaymentAdapter contract against what Omise needs | area:plugins, area:docs | เอกสารใน `docs/` เทียบ flow ของ Omise กับ `definePaymentAdapter`, ส่วนที่ต้องแก้ทำใน 1.1 |
| [#119](https://github.com/maritonx/easy-cms/issues/119) | Snapshot the generated GraphQL schema | area:plugins | SDL จาก config ที่ใช้ทุกชนิด field เทียบกับ snapshot ใน repo |
| [#120](https://github.com/maritonx/easy-cms/issues/120) | Test the GraphQL API with a real client and codegen | area:plugins | urql (หรือ Apollo) + GraphQL Code Generator ทำงานตาม `graphql.md`; แก้เอกสารที่ไม่ตรง |
| [#121](https://github.com/maritonx/easy-cms/issues/121) | Test the MCP server with Claude Desktop | area:plugins | Claude Desktop (และ Claude Code) ต่อด้วย API key ตาม `mcp.md`, อ่าน ร่าง publish ได้; แก้เอกสารที่ไม่ตรง |
| [#122](https://github.com/maritonx/easy-cms/issues/122) | Write down when an experimental package becomes stable | area:docs | หน้า versioning (EN/TH) มีเกณฑ์: ทดสอบกับของจริง, ไม่ breaking 3 minor ติดกัน, CI ครอบคลุมทุก option |

### M4 — `1.0.0` (2026-12-15) {#m4}

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#83](https://github.com/maritonx/easy-cms/issues/83) | Exit pre mode and release 1.0.0 | area:release, release-blocker | `changeset pre exit`, ทุกแพ็กเกจเป็น `1.0.0` บน `latest`, git tag และ GitHub release |
| [#84](https://github.com/maritonx/easy-cms/issues/84) | The website shows the 1.0 docs and a release announcement | area:docs | เว็บ build จาก 1.0.0 และมีหน้าประกาศ (เปิดให้กลับไปทำงานเว็บได้ที่ milestone นี้) |
| [#85](https://github.com/maritonx/easy-cms/issues/85) | Update SRS and DESIGN for 1.0 | area:docs | SRS §8 และ DESIGN §15 บันทึก 1.0, สัญญาความเสถียร, นโยบายการซัพพอร์ต |

### M5 — `Multi-instance & operations` (ไม่กำหนดวัน) {#m5}

ปิดสิ่งที่ทำให้รันหลาย instance ไม่ได้หรือดูแลระบบไม่ได้ ตาม [ADR-0051](adr/0051-reference-architecture.md) ไม่มีฟีเจอร์ใหม่ที่ผู้ใช้เห็น

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#153](https://github.com/maritonx/easy-cms/issues/153) | Claim scheduled jobs and webhook deliveries with `SKIP LOCKED` | area:core, release-blocker | เทสต์สอง instance บน Postgres เดียวกัน: ทุกงานรันครั้งเดียว; งานของ worker ที่ตายกลับเข้าคิวเมื่อ lease หมด ([ADR-0052](adr/0052-postgres-job-queue.md)) |
| [#154](https://github.com/maritonx/easy-cms/issues/154) | Run two instances against one Postgres in CI | area:core, area:release | CI รัน REST, login, upload ไป S3 และ jobs ผ่านสอง instance หลังตัวกระจายโหลด |
| [#155](https://github.com/maritonx/easy-cms/issues/155) | Configurable Postgres pool and `prepare`, tested behind PgBouncer | area:core | ตั้ง `prepare`, `statementTimeoutMs`, `idleTimeoutMs`, `connectTimeoutMs`, `applicationName` (ค่าปริยาย `'easy-cms'`) ได้, CI รันเทสต์หลักผ่าน PgBouncer แบบ transaction pooling, เอกสารมีสูตรจำนวน connection และคำเตือนสำหรับ serverless ([ADR-0055](adr/0055-database-isolation.md)) |
| [#156](https://github.com/maritonx/easy-cms/issues/156) | Document database isolation levels and test a separate schema | area:docs, area:core | หน้า "Database isolation" (EN/TH) อธิบาย L0–L3, CI รันบน role ที่มี `search_path` เป็น schema ของตัวเอง และตรวจว่าไม่มีตารางใน `public` |
| [#157](https://github.com/maritonx/easy-cms/issues/157) | JSON logs with a request id | area:core | ตัวเลือกให้ log เป็น JSON บรรทัดละรายการ มี request id ที่ส่งกลับใน header ด้วย; ค่าปริยายยังอ่านง่ายสำหรับ dev |
| [#158](https://github.com/maritonx/easy-cms/issues/158) | `/healthz` and `/readyz` in the Next and Nuxt adapters | area:adapters | สอง endpoint ทำงานเหมือน standalone; `/readyz` เช็กฐานข้อมูลและ migration |
| [#159](https://github.com/maritonx/easy-cms/issues/159) | Official Docker image | area:release | image ที่ build ใน CI สำหรับ `easy-cms serve`, รันเป็น non-root, ติด tag ตามเวอร์ชัน, เอกสาร docker ใช้ image นี้ |
| [#160](https://github.com/maritonx/easy-cms/issues/160) | Document the reference architecture and what is not supported | area:docs | หน้า deploy (EN/TH) บอกชุดที่รับรองและข้อจำกัดของ SQLite/local disk |
| [#161](https://github.com/maritonx/easy-cms/issues/161) | Load test at 1M documents | area:release | `load.ts` seed ได้ถึง 1M เอกสาร, workflow รายคืนเก็บผลและเตือนเมื่อ p95 ช้าลงเกิน 20%; ตัวเลขแรกบันทึกใน SRS |
| [#162](https://github.com/maritonx/easy-cms/issues/162) | Truthful `SECURITY.md`, Dependabot and CodeQL | area:security | `SECURITY.md` ตรงกับ 1.x, มี Dependabot และ CodeQL ใน `.github/`, เปิด secret scanning ใน Settings |

### M6 — `Security & identity` (ไม่กำหนดวัน) {#m6}

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#163](https://github.com/maritonx/easy-cms/issues/163) | Require single sign-on for everyone (turn off password login) | area:security | ตัวเลือกปิด login ด้วยรหัสผ่านทุกคน ยกเว้นบัญชีฉุกเฉินที่ระบุ ([ADR-0063](adr/0063-break-glass-passwords.md)) |
| [#164](https://github.com/maritonx/easy-cms/issues/164) | Map identity-provider groups to roles | area:security | claim กลุ่มจาก OIDC แมปเป็นบทบาท อัปเดตทุกครั้งที่ login, ทดสอบกับ Entra ID ([ADR-0083](adr/0083-roles-from-groups.md)) |
| [#165](https://github.com/maritonx/easy-cms/issues/165) | TOTP two-factor sign-in for password accounts | area:security | ตั้งและบังคับ TOTP ได้, มีรหัสกู้คืน, admin รีเซ็ตให้คนอื่นได้ และบันทึกใน audit log ([ADR-0084](adr/0084-totp.md)) |
| [#166](https://github.com/maritonx/easy-cms/issues/166) | Sign webhook timestamps to stop replays | area:core, area:security | ลายเซ็นครอบ timestamp, เอกสารบอกวิธีตรวจและช่วงเวลาที่ยอมรับ ([ADR-0060](adr/0060-webhook-signature-v2.md)) |
| [#167](https://github.com/maritonx/easy-cms/issues/167) | Rotate `EASY_CMS_SECRET` without logging everyone out | area:security | รับ secret เก่าและใหม่พร้อมกันช่วงหนึ่ง, เอกสารขั้นตอนหมุน ([ADR-0061](adr/0061-secret-rotation.md)) |
| [#172](https://github.com/maritonx/easy-cms/issues/172) | `schema` option for `@easy-cms/db-postgres` | area:core | ตารางทั้งหมดใช้ `pgSchema()`, คำสั่ง CLI ย้ายตารางของระบบที่ติดตั้งแล้วไป schema ใหม่ พร้อมเทสต์อัปเกรด |
| [#173](https://github.com/maritonx/easy-cms/issues/173) | Run with a database role that can only read and write data | area:core, area:security | `verify()` ไม่ใช้ DDL, เอกสารให้ `easy-cms migrate` ใช้ role เจ้าของ schema, CI รัน runtime ด้วย role ที่มีแค่ DML |
| [#168](https://github.com/maritonx/easy-cms/issues/168) | Rate limit the API | area:core, area:security | จำกัดต่อ IP และต่อ API key ได้ เก็บในฐานข้อมูลเพื่อใช้ได้หลาย instance ([ADR-0062](adr/0062-rate-limit.md)) |
| [#169](https://github.com/maritonx/easy-cms/issues/169) | OpenSSF Scorecard | area:security | workflow และ badge ใน README |
| [#170](https://github.com/maritonx/easy-cms/issues/170) | Security self-review against OWASP ASVS level 2 | area:security | ไล่ ASVS 5.0 L2 ทีละข้อ อ้างเลขข้อจากเอกสารจริง, [ผล](security/asvs-l2.md) แทนฉบับ L1 |

### M7 — `Scale (1M documents)` (ไม่กำหนดวัน) {#m7}

ทุกงานวัดกับ load test 1M เอกสาร ([#161](https://github.com/maritonx/easy-cms/issues/161)) ก่อนและหลัง

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#174](https://github.com/maritonx/easy-cms/issues/174) | Cache published public reads with ETag and cache tags | area:core, area:adapters | `ETag`, `s-maxage`, `stale-while-revalidate` ต่อ collection, purge ด้วย tag ต่อกับ Next และ Nuxt ([ADR-0054](adr/0054-http-cache-not-redis.md)) |
| [#175](https://github.com/maritonx/easy-cms/issues/175) | Cursor pagination for REST and the Local API | area:core | `?cursor=` คืน cursor ถัดไป, offset ยังใช้ได้แต่ API public จำกัดความลึก |
| [#176](https://github.com/maritonx/easy-cms/issues/176) | Trigram indexes for `like` and `contains` on Postgres | area:core | `index: 'trigram'` สร้าง GIN `pg_trgm`, ค้นภาษาไทยได้, load test แสดงผลต่าง |
| [#177](https://github.com/maritonx/easy-cms/issues/177) | Search adapter interface | area:plugins | `SearchAdapter` ใน core พร้อม `memorySearch()` ที่ตัดคำไทยด้วย `Intl.Segmenter` ส่วน adapter ของ search engine ภายนอกแยกไปทำทีหลัง ([ADR-0056](adr/0056-search-adapter.md)) |
| [#178](https://github.com/maritonx/easy-cms/issues/178) | Opt-in outbox for `afterChange` and webhooks | area:core | ตัวเลือกใน config ตาม [ADR-0053](adr/0053-outbox-for-after-hooks.md), เอกสารเรื่อง hook ที่รันซ้ำได้ |
| [#179](https://github.com/maritonx/easy-cms/issues/179) | OpenTelemetry traces and metrics | area:core | peer dependency แบบเลือกใช้, span ของ request และ query, metrics ของคิวงาน ([ADR-0057](adr/0057-opentelemetry-api-only.md)) |
| [#257](https://github.com/maritonx/easy-cms/issues/257) | Faster relationship filters, queries inside blocks, and saves under load at 1M | area:core, area:adapters | index คู่กับ `status`, `like` ขั้นต่ำ 3 ตัวอักษรบน field แบบ trigram, `writeConnections`, วิธีค้นในบล็อกในเอกสาร ([ADR-0058](adr/0058-slow-paths-at-1m.md)) |

### M8 — `Admin lists & shop` (ไม่กำหนดวัน) {#m8}

ย้ายออกจาก M6 (2026-10-29) ให้ M6 เหลือแต่ความปลอดภัย งานรายการใน admin ออกแบบพร้อมกัน ทำตามลำดับ: #88 → #271 → #272 → #279 → #280 → #281 → #282 → #283 → #87 → #89
(ปฏิทินใช้ตัวกรองและ saved views ร่วมกับหน้ารายการ และต้องให้ admin แสดงเวลาตาม `config.timeZone` ก่อน)
#279–#283 ทำให้หน้ารายการ ช่องเลือก และตัวเลขในเมนูรับข้อมูล 1 ล้านเอกสารต่อ collection ได้ (2026-10-30) ทำก่อน #87 เพราะ saved views เก็บจำนวนต่อหน้าและความหนาแน่นของแถวด้วย
ปฏิทิน (#272) ย้ายมาทำก่อน #279–#283 (2026-10-30): ใช้ตัวกรองจาก #88 ได้เลย ส่วน saved views ของโหมดปฏิทินไปทำพร้อม #87

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#86](https://github.com/maritonx/easy-cms/issues/86) | Omise payments for the shop: PromptPay, cards, mobile banking | area:plugins | |
| [#279](https://github.com/maritonx/easy-cms/issues/279) | List pages and totals that hold up at 1M documents | area:admin, area:core | collection 1M แสดงหน้าแรกโดยไม่รอการนับ, จำนวนเกิน 10,000 แสดง "10,000+", เลือกจำนวนต่อหน้าและไปหน้าที่ต้องการได้ |
| [#280](https://github.com/maritonx/easy-cms/issues/280) | Bulk actions on every matching document, run on the server | area:admin, area:core | เลือกทุกรายการที่ตรงเงื่อนไข ทำเป็นงานเบื้องหลังพร้อมความคืบหน้าและสรุป ข้ามเอกสารที่ไม่มีสิทธิ์ ลบเกิน 100 ต้องพิมพ์จำนวน |
| [#281](https://github.com/maritonx/easy-cms/issues/281) | List table: sticky header, compact rows and retry | area:admin | |
| [#282](https://github.com/maritonx/easy-cms/issues/282) | Relationship picker and media library for large collections | area:admin | |
| [#283](https://github.com/maritonx/easy-cms/issues/283) | Sidebar counts and ⌘K at scale | area:admin, area:core | |
| [#87](https://github.com/maritonx/easy-cms/issues/87) | Saved list views in the admin | area:admin | |
| [#88](https://github.com/maritonx/easy-cms/issues/88) | List filters with several conditions | area:admin | |
| [#271](https://github.com/maritonx/easy-cms/issues/271) | Show admin dates in config.timeZone | area:admin | ทุกวันที่และช่องกรอกวันที่ใน admin ใช้ `config.timeZone` เมื่อตั้งไว้ |
| [#272](https://github.com/maritonx/easy-cms/issues/272) | Calendar view for collections and scheduled publishing | area:admin | โหมดปฏิทินในหน้ารายการ (`admin.calendar`) และหน้า Content calendar: เดือน/สัปดาห์/วัน/agenda, ลากเปลี่ยนวันพร้อมทางเลือกด้วยคีย์บอร์ด, สร้างจากช่องว่าง ([ADR-0064](adr/0064-calendar-view.md)) |
| [#89](https://github.com/maritonx/easy-cms/issues/89) | Export a list to CSV | area:admin | |

### M10 — `Fields & editor` (ไม่กำหนดวัน) {#m10}

จากการคุยเรื่องฟิลด์ (2026-11-02) ทำ**ก่อน** #283, #87, #89 ของ M8 และก่อน M9 ตามลำดับ: #325 → #326 → #327 → #328
- มีอยู่แล้วจึงไม่ทำซ้ำ: `admin.condition` (แบบประกาศ ใช้ทั้ง admin และ server), `group` / `array` / `blocks`, `admin.layout` (tab, row, collapsible) และ GraphQL เป็น plugin
- เงื่อนไขยังเป็นแบบประกาศ ไม่รับฟังก์ชัน เพราะ config ไม่ถูกส่งไปเบราว์เซอร์ และ server ต้องตรวจเงื่อนไขเดียวกันได้ ตรรกะที่ซับซ้อนกว่านั้นใช้ ui field
- rich text ยังเป็น Tiptap (เทียบกับ Lexical แล้ว: แอดมินเป็น Vue ส่วน Lexical มี binding ทางการแค่ React และยังเป็น 0.x) block ใน rich text อยู่ในรูปแบบ JSON ของ Tiptap จึงไม่ต้อง migrate
- relationship ไปหลาย collection ทำก่อน block ใน rich text เพราะการ์ดเอกสารใช้มัน

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#325](https://github.com/maritonx/easy-cms/issues/325) | A ui field: a component in the edit form that stores nothing | area:core, area:admin | แสดง component ได้ทุกที่ในฟอร์ม ไม่เพิ่มคอลัมน์ ไม่อยู่ใน REST, GraphQL, MCP และ typegen |
| [#326](https://github.com/maritonx/easy-cms/issues/326) | Rich text: links to documents, kept by id | area:core, area:admin | ลิงก์ไปบทความและหน้า เปลี่ยน slug แล้ว HTML ตาม เอกสารที่ถูกลบแสดงเป็นข้อความ |
| [#327](https://github.com/maritonx/easy-cms/issues/327) | Relationships to several collections | area:core, area:admin, area:adapters | `to: ['posts', 'pages']` กรองด้วย `relationTo` ได้ populate และสิทธิ์แยกตาม collection type เป็น union |
| [#328](https://github.com/maritonx/easy-cms/issues/328) | Rich text: blocks between paragraphs | area:core, area:admin | การ์ดเอกสารและ callout ในเนื้อหา validate และ populate ได้ แสดงด้วย renderer ของผู้ใช้ |

### M12 — `Multi-runtime` (ไม่กำหนดวัน) {#m12}

จากการคุยเรื่องหลาย runtime (2026-11-13, [ADR-0067](adr/0067-multi-runtime.md)): ตัว CMS ทั้งหมด (แอดมิน, API, การบันทึก) รันได้บน Bun, Deno และ Cloudflare Workers ไม่ใช่แค่การอ่าน ซึ่งขยายจาก M11
1. `src/runtime/` + lint + เทสของ build + พารามิเตอร์ scrypt ที่ใช้ 32 MB (1.44)
2. smoke test ของ Bun และ Deno ใน CI
3. Cloudflare Workers แบบ standalone: `easy-cms build --target workers`, Turso, Workers Assets, Cron Triggers, smoke test ด้วย `wrangler dev` (workerd) + `sqld` + S3 (rustfs) ทุก pull request; Hyperdrive ยังไม่ได้ทำ
4. ภายหลัง: Nuxt บน Cloudflare, Next (OpenNext), D1, adapter `images`

### M11 — `Edge reads` (ไม่กำหนดวัน) {#m11}

จากการคุยเรื่อง Edge Runtime (2026-11-02): รองรับทั้ง Vercel และ Cloudflare เฉพาะ**การอ่านเนื้อหา**
- ตัว CMS (แอดมิน, API, การบันทึก) อยู่บน Node.js เพราะใช้ scrypt (รหัสผ่าน), sharp (ขนาดรูป), driver แบบ TCP, SMTP และ disk ซึ่ง Edge ไม่มี และ Edge ที่อยู่ไกลฐานข้อมูลทำให้ query ช้าลงอยู่แล้ว
- client เป็น subpath ของ core ไม่ใช่แพ็กเกจใหม่ core ติดตั้งแค่ `jiti` (`sharp` เป็น optional peer) และ subpath นี้มี entry ของตัวเอง ไม่มี code splitting และมีเทสต์ว่าไฟล์ที่ build ไม่มี `node:`
- อ่านอย่างเดียวก่อน การเขียนค่อยเพิ่มเมื่อมีคนขอ cache ใช้ของแพลตฟอร์ม (ส่ง option ของ `fetch` ต่อให้) ไม่ทำ cache เอง

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#336](https://github.com/maritonx/easy-cms/issues/336) | Read content on the edge: @easy-cms/core/client | area:core | อ่านบทความ global และฉบับร่างด้วย preview token ได้ใน `edge-runtime` และ `workerd` ใน CI, ไฟล์ที่ build ไม่มี `node:`, หน้า edge ในตัวอย่าง Next แสดงเนื้อหาได้ |

### M9 — `Integrations & social` (ไม่กำหนดวัน) {#m9}

จากการคุยเรื่องโพสไปหลายช่องทาง (2026-10-30) ทำหลัง M8 ตามลำดับ: #311 → #312 → #313 → #314 → #356
- คุยเรื่อง Integrations เพิ่ม (2026-11-03): หน้าเดียวแบบ Vercel อยู่ในกลุ่ม Integrations ของ Settings แบ่งหมวด Social & messaging, AI, Notifications และ Automation พร้อมการ์ดอ่านอย่างเดียวของสิ่งที่ตั้งในโค้ด (Email, Storage, Search, Sign-in, Payments)
- ติดตั้ง plugin ครั้งเดียวต่อหมวด (`plugin-social`, `plugin-notify`, `plugin-ai`) แล้วเปิดใช้ผู้ให้บริการแต่ละตัวด้วยคลิก เชื่อมได้หลายบัญชีต่อผู้ให้บริการ
- Telegram ใช้แจ้งเตือนผู้ดูแล (#356) ไม่ใช่ช่องทางโพส
- หน้า admin ติดตั้ง plugin ไม่ได้ (ต้องแก้โค้ดและ deploy) แต่เชื่อมบัญชีของ plugin ที่ติดตั้งแล้วได้ ทั้งแบบ OAuth และแบบวาง token
- secret ที่เชื่อมผ่าน admin เข้ารหัส AES-256-GCM ในฐานข้อมูลด้วย key จาก `EASY_CMS_SECRET` ถ้าตั้ง env ไว้ env ชนะ
- social post เป็น collection แยก โพสด้วยมือหรือตั้งเวลา (ยังไม่โพสอัตโนมัติ) สถานะแยกต่อช่องทาง
- ช่องทางแรก: webhook (Make/n8n ซึ่งใช้ต่อ X ได้โดยไม่ต้องจ่ายค่า X API), Facebook Page และ LINE OA (การ์ด)
- ใช้กับ easycms.dev ก่อนเปิดให้คนอื่นใช้ plugin นี้จึงเป็น experimental

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#311](https://github.com/maritonx/easy-cms/issues/311) | Integrations page: plugins connect to outside providers | area:core, area:admin, area:security | plugin ประกาศการเชื่อมต่อแบบ OAuth และแบบช่องกรอกได้, admin เชื่อมและทดสอบได้, secret เข้ารหัสและอยู่รอดเมื่อเปลี่ยน secret, role ที่ไม่มี `integrations` มองไม่เห็น |
| [#312](https://github.com/maritonx/easy-cms/issues/312) | Social plugin: post to several channels from the admin | area:plugins, area:admin | โพสทันทีและตั้งเวลาไปสองช่องทาง webhook ได้, ช่องหนึ่งล้มอีกช่องยังไป, ลองใหม่เฉพาะช่องที่ล้ม, Share เติมข้อมูลจากเอกสาร |
| [#313](https://github.com/maritonx/easy-cms/issues/313) | Social plugin: Facebook Page and LINE OA channels | area:plugins | โพสไป Page และ LINE OA ทดสอบได้, ความผิดพลาดบอกเหตุผลจากผู้ให้บริการ, คู่มือสร้าง Meta app และ LINE channel |
| [#314](https://github.com/maritonx/easy-cms/issues/314) | Post easycms.dev articles with the social plugin, and document it | area:docs, area:plugins | บทความบน easycms.dev โพสไป Facebook, LINE และ X จาก admin, คู่มือ EN/TH ครบทุกขั้น |
| [#356](https://github.com/maritonx/easy-cms/issues/356) | Notify plugin: Telegram notifications for admins | area:plugins, area:admin | Telegram ได้รับแจ้งเมื่อมีฟอร์มใหม่และตั้งเวลาเผยแพร่ล้มเหลว, ส่งไม่สำเร็จลองใหม่, ปิดเรื่องที่แจ้งต่อ connection ได้ |

### M12 — `AI` (ไม่กำหนดวัน) {#m12}

จากการคุยเรื่อง Integrations (2026-11-03) ทำหลัง #311 ตามลำดับ: #357 → #358
- ผู้ให้บริการ: Claude, GPT, Gemini และแบบ OpenAI-compatible เรียกผ่าน HTTP ไม่ใช้ SDK key เข้ารหัสในฐานข้อมูล หรือจาก env ซึ่งชนะ
- คุมค่าใช้จ่าย: แสดง token ที่ใช้ต่อเดือน, จำกัดต่อผู้ใช้ต่อวัน (ค่าเริ่มต้น 100 ครั้ง), admin ปิดทีละ feature ได้
- แจ้งว่าข้อความและรูปจะถูกส่งไปยังผู้ให้บริการ และต้องยอมรับตอนเปิดใช้ครั้งแรก
- feature รอบแรก: alt text, SEO, แปลภาษา; ช่วยเขียนใน rich text และข้อความโพสต์ social ทำตามมา

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#357](https://github.com/maritonx/easy-cms/issues/357) | AI plugin: connect Claude, GPT, Gemini and OpenAI-compatible providers | area:plugins, area:security | ผู้ให้บริการแต่ละตัวตอบผ่าน API จำลองได้, ใช้ connection เริ่มต้นและต่อ feature ได้, จำกัดต่อวันปฏิเสธครั้งที่ 101, การ์ดแสดง token ที่ใช้ |
| [#358](https://github.com/maritonx/easy-cms/issues/358) | AI features: alt text, SEO fields and translation | area:plugins, area:admin | alt text, SEO และแปลไทย ↔ อังกฤษเติมจากผู้ให้บริการจำลอง และบันทึกหลังตรวจ |

### M13 — `Apps` (ไม่กำหนดวัน) {#m13}

จาก grilling เรื่องทิศทาง (2026-11-08, [ADR-0065](adr/0065-code-first-application-engine.md)): นักพัฒนาสร้าง CRM, ระบบจอง
หรือร้านค้าด้วย Easy CMS ได้ โดยยังเป็น code-first และไม่ทำ UI builder ทำตามลำดับ: actions → #86 Omise → views →
Kanban → ธีม → พื้นที่ฟอร์ม → CRM → Booking แต่ละงาน grill ก่อนลงมือ ปรับคำโปรยบนเว็บหลัง actions, Kanban และ CRM template ออก

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#386](https://github.com/maritonx/easy-cms/issues/386) | Custom actions: document, row and bulk buttons that run server code | area:core, area:admin | ประกาศใน config, มีสิทธิ์และการยืนยัน, แสดงผลลัพธ์, ใช้ได้ทั้งบนเอกสาร แถวในรายการ และหลายรายการ |
| [#387](https://github.com/maritonx/easy-cms/issues/387) | Custom list views: your component as a view of the list | area:admin | component ได้ผลลัพธ์ query และ `api`, เปลี่ยน query และเลือกเอกสารผ่าน event, สลับกับตารางหรือแทน (`default: true`) |
| [#388](https://github.com/maritonx/easy-cms/issues/388) | Kanban view, built on custom list views | area:admin | จัดกลุ่มตาม select, ลากเปลี่ยนคอลัมน์บันทึกตามสิทธิ์, ใช้คีย์บอร์ดได้ |
| [#389](https://github.com/maritonx/easy-cms/issues/389) | Admin theme: fonts, favicon and admin.css | area:admin, area:docs | ฟอนต์ (CSP เฉพาะโดเมนที่ประกาศ), favicon, `admin.css`; เอกสารบอกว่าตัวแปร CSS และ `data-ecms` เป็นสัญญา selector อื่นไม่รับประกัน |
| [#390](https://github.com/maritonx/easy-cms/issues/390) | Your component as the edit page's form | area:admin | `admin.edit.component` แทนพื้นที่ฟอร์ม, ส่วนหัว บันทึก ฉบับร่าง ประวัติ ยังเป็นของระบบ, ใช้ `set-field`/`change` |
| [#391](https://github.com/maritonx/easy-cms/issues/391) | CRM template for create-easy-cms | area:release, area:docs | ลูกค้า ดีลใน Kanban กิจกรรม และ actions สร้างจาก `create-easy-cms` แล้ว e2e ผ่าน |
| [#392](https://github.com/maritonx/easy-cms/issues/392) | Booking template for create-easy-cms | area:release, area:docs | บริการ ช่วงเวลา การจองในปฏิทิน ยืนยัน/ยกเลิกด้วย action รับมัดจำผ่าน Omise |

### M14 — `Realtime` (ไม่กำหนดวัน) {#m14}

ระดับ 2 ของ [ADR-0069](adr/0069-typescript-backend-six-levels.md): แอป subscribe การเปลี่ยนแปลงของ collection
ออกแบบใน [ADR-0070](adr/0070-realtime.md) ทำทีละชิ้นตามลำดับ

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| — | Realtime: subscribe to changes in a collection | area:core, area:docs | `realtime: true`, `GET <api>/realtime` (SSE) ตามสิทธิ์ของผู้ subscribe แต่ละคน, `Last-Event-ID` และ `reset`, `subscribe()`/`live()` ของ client, `useLive()` ของ React และ Vue, `cms.subscribe()`; เทส integration, หลาย instance, e2e และ smoke บน Workers ผ่าน |
| — | Live updates in the admin: lists and edit pages follow others' saves | area:admin | รายการและหน้าแก้ไขอัปเดตจากการบันทึกของคนอื่น ถามก่อนทับ หนึ่ง connection ต่อแท็บ ([ADR-0071](adr/0071-admin-live-updates.md)) |
| — | Presence and conflicts in the admin: who else is editing, refusing stale saves | area:core, area:admin | บอกว่าใครแก้เอกสารเดียวกันอยู่, เซิร์ฟเวอร์ตอบ 409 เมื่อบันทึกทับฉบับที่ใหม่กว่า |
| — | Custom channels, WebSocket and streamed responses | area:core | ส่ง message ของตัวเองผ่าน protocol เดียวกัน, WebSocket ใช้ message เดียวกับ SSE |

### M15 — `Escape hatches` (ไม่กำหนดวัน) {#m15}

หลักการของทุกระดับใน [ADR-0069](adr/0069-typescript-backend-six-levels.md): ทุกอย่างที่ Easy CMS ทำให้ dev เขียนเองได้
ทางที่ข้ามกฎสิทธิ์ต้องเห็นในโค้ด ออกแบบใน [ADR-0072](adr/0072-escape-hatches.md) ทำทีละชิ้นตามลำดับ backend ก่อน admin
ของที่มีแล้วรวมไว้ใน [Escape hatches](https://easycms.dev/docs/escape-hatches)

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#439](https://github.com/maritonx/easy-cms/issues/439) | Transactions and raw SQL: cms.transaction and sql | area:core, area:docs | `cms.transaction(tx => …)` ที่ `tx` ผ่านกฎสิทธิ์และ hook, `` sql`…` `` ที่ค่าเป็น parameter เสมอ, `after*` webhook และ realtime รอ commit; เทสบน SQLite, Turso, Postgres และ Workers ผ่าน |
| [#440](https://github.com/maritonx/easy-cms/issues/440) | Endpoint access, onResponse and onError | area:core, area:docs | `endpoints[].access`, `onResponse` และ `onError` ระดับ config (เป็นรายการได้) |
| [#441](https://github.com/maritonx/easy-cms/issues/441) | SQL and data migrations, and easy-cms seed | area:core, area:docs | `migrate:create --empty` / `--data` (`.ts` รับ `tx` ใน transaction เดียวกับ SQL), `easy-cms seed` ใช้ใน template ของ `create-easy-cms` |
| [#442](https://github.com/maritonx/easy-cms/issues/442) | admin: { enabled: false } in every adapter | area:core, area:docs | ปิด admin ได้ใน Next.js, Nuxt และ `easy-cms serve` โดย API ยังทำงาน |
| [#443](https://github.com/maritonx/easy-cms/issues/443) | easy-cms build:admin: Vue, React and Svelte admin components | area:admin, area:docs | build `.vue` / `.tsx` / `.svelte` เป็นโมดูลไฟล์เดียวตามสัญญาของ ADR-0018 พร้อมตัวอย่างที่ e2e ผ่าน |
| [#508](https://github.com/maritonx/easy-cms/issues/508) | Header and list action slots: actions on the list, custom elements in the edit and list headers | area:admin, area:core, area:docs | `actions` แบบ `on: 'list'`, `admin.editHeader` / `admin.listHeader` รับ custom element `ecms-*`; e2e ผ่าน (ตกลง 2026-11-30) |
| [#509](https://github.com/maritonx/easy-cms/issues/509) | Docs: deep pages on big tables, and row security with Where | area:docs, area:core | สูตร cursor และ deferred join, เหตุผลที่ไม่มี GIN บน blocks (ADR-0058), ตัวอย่างสิทธิ์รายแถวด้วย `Where` พร้อมเทสยอดรวมและ pagination |

### M16 — `Studio` (ไม่กำหนดวัน) {#m16}

ให้ dev เห็นหน้า admin ของ config ตัวเองภายในไม่กี่วินาทีโดยไม่ต้องติดตั้ง เพื่อเลือก Easy CMS ออกแบบใน [ADR-0074](adr/0074-studio.md)
core ตัวจริงรันในหน้า sandbox กับฐานข้อมูลในหน่วยความจำ (Service Worker ส่ง request ต่อ) Studio เป็น static site ไม่มี backend และไม่ต้อง login
ตัวชี้วัดหลักคือสัดส่วนคนที่กด Copy CLI ต่อคนเปิด Studio เป้าไม่ต่ำกว่า 5%
v0.1 (งาน 6–10) อยู่ใน [#480](https://github.com/maritonx/easy-cms/pull/480) งานที่เหลือเป็น issue ใน GitHub Milestone `Studio`

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#480](https://github.com/maritonx/easy-cms/pull/480) (6) | Core and drizzle run in the browser | area:core | build สำหรับเบราว์เซอร์ (condition `easy-cms-browser`) ไม่มี `node:*`, ผลเหมือนฝั่ง Node, รันใน headless Chrome ได้ |
| [#480](https://github.com/maritonx/easy-cms/pull/480) (7) | In-memory SQLite adapter | area:adapters | SQLite แบบ WASM ในหน่วยความจำ รองรับ `push` ผ่านเทสชุดเดียวกับ adapter อื่นทั้งใน Node และเบราว์เซอร์; ในเบราว์เซอร์ login → CRUD → `admin/ui/schema` ผ่าน |
| [#480](https://github.com/maritonx/easy-cms/pull/480) (8) | Admin studio mode | area:admin | export SPA แบบ static, bearer token แทน cookie, รับ schema ใหม่ผ่าน `postMessage` โดยไม่ reload |
| [#480](https://github.com/maritonx/easy-cms/pull/480) (9) | Studio app | area:studio | e2e: เพิ่ม field ในโค้ด → เห็นในฟอร์ม admin → สร้างเอกสารได้; config ผิดแล้ว preview เดิมยังอยู่ |
| [#480](https://github.com/maritonx/easy-cms/pull/480) (10) | Studio share links and export | area:studio, area:core | ลิงก์ Studio → `create-easy-cms --from` ได้ `easy-cms.config.ts` ตัวเดิม |
| [#481](https://github.com/maritonx/easy-cms/issues/481) | Deploy Studio to studio.easycms.dev, with analytics | area:studio, area:release | เปิดที่ studio.easycms.dev ได้, ลิงก์แชร์เปิดที่อื่นได้, `studio-copy-command` ขึ้นใน Umami |
| [#485](https://github.com/maritonx/easy-cms/issues/485) | nested-docs, form-builder and social run in browsers | area:studio, area:plugins | ไม่ import `node:*` และใช้ได้จริงใน Studio |
| [#482](https://github.com/maritonx/easy-cms/issues/482) | Studio: view the admin as each role | area:studio | สลับเป็นแต่ละ role ของ config (`auth.roles`) แล้วเห็นผลของ access ทันที อยู่หน้าเดิม |
| [#483](https://github.com/maritonx/easy-cms/issues/483) | create-easy-cms --from installs at least the link's version | area:studio | ลิงก์ที่ใหม่กว่า CLI ติดตั้ง `@easy-cms/core@^<version ของลิงก์>`, ลิงก์เก่ากว่าได้ version ของ CLI |
| [#484](https://github.com/maritonx/easy-cms/issues/484) | Studio: 10 templates in a dialog | area:studio | เลือก 10 เทมเพลต (Blog, Company, Shop, Booking, CRM, Job board, Restaurant, Courses, Real estate, Multi-tenant SaaS) จาก modal แล้วแต่ละตัวเปิดพร้อมข้อมูลตัวอย่าง, `?template=` |
| [#515](https://github.com/maritonx/easy-cms/issues/515) | Studio: state machine diagram | area:studio | แสดง diagram ของ `stateMachine` แบบอ่านอย่างเดียว คลิกแล้วกระโดดไปบรรทัดในโค้ด เตือน state ที่ไปไม่ถึง |

### M17 — `Business engine` (ไม่กำหนดวัน) {#m17}

ระดับ 4 และ 5 ของ [ADR-0069](adr/0069-typescript-backend-six-levels.md): logic ทางธุรกิจที่ประกาศใน TypeScript config เป็นแหล่งความจริงเดียว
หน้า admin สร้างปุ่มและค่าสดจาก config ส่วน Studio แสดงผลอย่างเดียว ไม่เพิ่ม infra (ADR-0052) ทำงานบนทุก adapter
ทำทีละชิ้นจากเล็กไปใหญ่ ตกลงกันเมื่อ 2026-11-30 (`directions/images/5 - business logic engine`)
สิทธิ์รายแถวด้วย `Where` มีอยู่แล้ว (access คืน `Where` แล้วกรองใน SQL) จึงไม่อยู่ใน milestone นี้

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#510](https://github.com/maritonx/easy-cms/issues/510) | Computed fields: stored and virtual values from other fields | area:core, area:admin, area:docs | `computed: { mode, deps, compute }`, `stored` filter/sort ได้, ค่าสดใน admin ผ่าน endpoint `compute`, `easy-cms recompute`; เทสบน SQLite, Postgres และ db-memory ผ่าน ([ADR-0075](adr/0075-computed-fields.md)) |
| [#511](https://github.com/maritonx/easy-cms/issues/511) | State machine: states, guarded transitions and locked fields | area:core, area:admin, area:docs | `stateMachine`, `cms.transition()` แบบ CAS (ชน = 409), transition เป็น action (REST, GraphQL, MCP), `lock`, ประวัติ `state-transitions` ([ADR-0076](adr/0076-state-machine.md)) |
| [#512](https://github.com/maritonx/easy-cms/issues/512) | Kanban view: built in, moves cards through state machine transitions | area:admin, area:docs | Kanban ในตัวตาม ADR-0065, ลากการ์ด = transition, วางในคอลัมน์ที่ไม่มี transition ไม่ได้ |
| [#513](https://github.com/maritonx/easy-cms/issues/513) | Task queue: one-off jobs with payloads, retries and idempotency keys | area:core, area:admin, area:docs | `defineTask`, `cms.jobs.enqueue()` หลัง commit, retry/backoff, `concurrency`, idempotency key, แท็บ Tasks ([ADR-0077](adr/0077-task-queue-and-durable-workflows.md)) |
| [#514](https://github.com/maritonx/easy-cms/issues/514) | Durable workflows: step.run, step.sleep and step.waitForEvent | area:core, area:admin, area:docs | `defineWorkflow`, replay หลัง process ตาย, event ที่มาก่อนไม่หาย, `needs_attention`, `createTestCms()` กับนาฬิกาจำลอง, smoke บน Workers ([ADR-0077](adr/0077-task-queue-and-durable-workflows.md)) |

---

### M18 — `Admin for every system` (ไม่กำหนดวัน) {#m18}

แอดมินของระบบที่ไม่ใช่ CMS ยังรู้สึกเป็น CMS จากคำบนหน้าจอ เมนู และ dashboard แก้แบบ code-first: เพิ่มชิ้นส่วนให้ config ประกอบหน้าแอดมินเอง
และให้ template เป็นตัวอย่าง ไม่มี preset ที่ซ่อนพฤติกรรม ตกลงกันเมื่อ 2026-12-01 ([ADR-0078](adr/0078-admin-for-every-system.md))

| # | Issue | Labels | เสร็จเมื่อ |
|---|---|---|---|
| [#525](https://github.com/maritonx/easy-cms/issues/525) | Admin wording that fits any system: neutral defaults, admin.messages, brand leaks, Media in a group | area:admin, area:core, area:docs | หัวข้อ tile ตามกลุ่มเมนู, "New {singular}", `admin.messages`, `<title>` เป็นชื่อแบรนด์, Media ใช้ `admin.group` |
| [#526](https://github.com/maritonx/easy-cms/issues/526) | $me, $now, $today, $startOfWeek and $startOfMonth in where | area:core, area:admin, area:docs | ตัวแทนค่าใน REST, GraphQL, `admin.views` และ saved views ตาม `timeZone` |
| [#527](https://github.com/maritonx/easy-cms/issues/527) | Dashboards made in the config: stat and list widgets, named built-in panels, per role, admin.home | area:core, area:admin, area:docs | widget `stat`/`list` ตามสิทธิ์อ่าน, panel ในตัวที่มีชื่อ, dashboard ตาม role, `admin.home` |
| [#528](https://github.com/maritonx/easy-cms/issues/528) | CRM and Booking templates that don't look like a CMS | area:studio, area:docs | template สองตัวใน Studio ใช้ทุกอย่างข้างบน |
| [#529](https://github.com/maritonx/easy-cms/issues/529) | The other templates, and "Build a CRM" / "Build a booking system" guides | area:studio, area:docs | template ที่เหลือ และ guide สองหน้า (EN/TH) |

---

## 3. 1.x: open source ที่องค์กร self-host ได้ {#one-x}

ตกลงเมื่อ 2026-10-18 หลังทบทวนจุดแข็งจุดอ่อนเทียบกับ Strapi, Payload, Directus และ WordPress

- **เป้าหมาย:** องค์กรเอาไป self-host เองได้อย่างมั่นใจ วัดจากคุณภาพทางเทคนิค ไม่มีสัญญาหรือ SLA
- **สถาปัตยกรรมอ้างอิง:** Postgres + storage แบบ S3 + app stateless หลาย instance ([ADR-0051](adr/0051-reference-architecture.md)); SQLite และ local disk สำหรับ dev และ instance เดียว
- **ขนาดเป้าหมาย:** 1M เอกสารต่อ collection, editor พร้อมกัน 200 คน, API p95 ต่ำกว่า 200 ms
- **ไม่เพิ่ม infra:** คิวงานใช้ Postgres ([ADR-0052](adr/0052-postgres-job-queue.md)), cache ใช้ HTTP/CDN ([ADR-0054](adr/0054-http-cache-not-redis.md))
- **multi-tenant:** แนะนำ CMS แยกต่อลูกค้า (instance-per-client) เป็นหลัก ส่วน plugin เหมาะกับหลายเว็บในเครือเดียวกัน
- **localization:** เก็บแบบคอลัมน์ต่อภาษาต่อไป เหมาะกับไม่เกิน 5 ภาษา
- **ผู้ดูแล:** หา co-maintainer เพื่อลดการพึ่งคนเดียว

---

## 4. 2.0: ค่าเริ่มต้นที่ดีกว่า และลบของเก่า {#two-zero}

ตกลงเมื่อ 2026-12-25 ([ADR-0088](adr/0088-what-2-0-changes.md)) กำหนดออก 2027-05-04 หลัง Node.js 22 หมดอายุ
งานอยู่ใน [milestone 2.0](https://github.com/maritonx/easy-cms/milestone/18)

- **ไม่ใช่รุ่นฟีเจอร์:** ฟีเจอร์ยังออกใน 1.x และไม่รับ breaking change เพิ่มนอกจากใน ADR
- **เปลี่ยนค่าเริ่มต้น:** outbox เปิด, กฎ `update` ตรวจเอกสารหลังแก้ด้วย, `required` ของ field หลายภาษาตรวจภาษาหลักตอนเผยแพร่,
  log เป็น JSON ใน production
- **ลบหรือเลิกรองรับ:** ชื่อเก่าของ `EASY_CMS_DEP001`–`006`, header `x-easy-cms-signature`, กฎ sign-in ที่หน้าแอดมินห้าม, Node.js ต่ำกว่า 24.11
- **ไม่เปลี่ยน:** `apiVersion` ของ plugin, adapter และ admin (ยังเป็น 1) และ API ที่ sync

| ช่วง | งาน |
| --- | --- |
| ม.ค. 2027 | คำเตือนใน 1.x อย่างน้อยสามเดือนก่อน 2.0.0 ([#675](https://github.com/maritonx/easy-cms/issues/675)) พร้อมตัวเลือกของ [#620](https://github.com/maritonx/easy-cms/issues/620) และ [#587](https://github.com/maritonx/easy-cms/issues/587) |
| ม.ค.–มี.ค. | outbox พร้อมเป็นค่าเริ่มต้น ([#674](https://github.com/maritonx/easy-cms/issues/674)), ออก 1.x จาก branch ของตัวเอง ([#676](https://github.com/maritonx/easy-cms/issues/676)) |
| ต้น เม.ย. | แยก branch 1.x, รวม breaking change ([#677](https://github.com/maritonx/easy-cms/issues/677)–[#680](https://github.com/maritonx/easy-cms/issues/680)) แล้วออก RC ([#682](https://github.com/maritonx/easy-cms/issues/682)) |
| 4 พ.ค. | 2.0.0 ([#683](https://github.com/maritonx/easy-cms/issues/683)) พร้อมคู่มืออัปเกรด ([#681](https://github.com/maritonx/easy-cms/issues/681)) |

ถ้าคำเตือนออกช้ากว่ากำหนด ให้เลื่อน 2.0.0 ตาม ไม่ลดเวลาเตือน

### Stable plugins {#stable-plugins}

ตกลงเมื่อ 2026-12-27: ถอดป้าย experimental ของ MCP, GraphQL, ร้านค้า และ analytics ใน 1.x ตาม[เกณฑ์ในหน้า versioning](../website/guide/versioning.md#experimental)
งานอยู่ใน [milestone Stable plugins](https://github.com/maritonx/easy-cms/milestone/19)

| Plugin | ตรวจจบภายใน | ถอดป้ายเร็วสุด |
| --- | --- | --- |
| MCP ([#697](https://github.com/maritonx/easy-cms/issues/697)), GraphQL ([#698](https://github.com/maritonx/easy-cms/issues/698)) | 15 ม.ค. 2027 | 12 ก.พ. |
| ร้านค้า ([#699](https://github.com/maritonx/easy-cms/issues/699)) หลัง [#662](https://github.com/maritonx/easy-cms/issues/662) | 12 ก.พ. | 12 มี.ค. |
| Analytics ([#700](https://github.com/maritonx/easy-cms/issues/700)) | 26 ก.พ. | 26 มี.ค. |

- **ไม่กั้น 2.0:** ตัวที่ตรวจไม่จบภายใน 6 มี.ค. ออกพร้อม 2.0 โดยยังติดป้าย
- **breaking change ทำใน 1.x** ก่อนถอดป้าย ร้านค้าไม่ต้องรอ Omise ([#86](https://github.com/maritonx/easy-cms/issues/86))
- **Social posts** ยังติดป้ายจนกว่า [#314](https://github.com/maritonx/easy-cms/issues/314) จะเสร็จ

---

## 5. หลัง 1.0 (ยังไม่ได้ตัดสินใจ, ไม่สร้างเป็น issue) {#later}

- **ร้านค้า:** Stripe Checkout, ตะกร้าแบบ web component, กันสต็อกระหว่างชำระเงิน, ค่าส่ง/VAT/คูปองสำเร็จรูป,
  สมาชิกรายเดือน, บัญชี Stripe แยกต่อ tenant
- **Admin:** layout ภายใน group/array, dashboard ที่ปรับแต่งได้, ค่าที่ผู้ใช้ตั้งเก็บบน server, โหมดกระชับ,
  กู้คืนหลังลบ, แก้เมนูจากหน้า admin, ลากวางเพื่อย้ายหรือเรียงหน้าย่อย, ซ่อนหรือเรียงกล่องในตัวของแดชบอร์ด
- **MCP:** แบบ stdio (`easy-cms mcp`), OAuth สำหรับ client ที่ส่ง header ไม่ได้
- **อัปโหลดจากลิงก์:** proxy ขาออก (`HTTP_PROXY`), ดึงรูปอัตโนมัติเมื่อวางเนื้อหาลงใน rich text
- **SEO:** FAQPage JSON-LD, ตรวจคุณภาพเนื้อหา
- **Runtime:** Bun (`bun --bun easy-cms serve`), Yarn Plug'n'Play
- **หน้าย่อย:** ไล่อัปเดตผ่านคิวงาน ([ADR-0052](adr/0052-postgres-job-queue.md)) สำหรับต้นไม้ขนาดใหญ่
- **Redirects:** export เป็น `_redirects`/`vercel.json`, นำเข้าจาก CSV, pattern/wildcard
- **SSO:** SAML (เปิดให้ทำเป็น plugin ของ community), SCIM, WebAuthn/passkey
- **Audit log:** ส่งออกแบบ real-time (syslog, SIEM)
- **Deploy คลิกเดียว:** template สำหรับ Nuxt, ปุ่มบน[เว็บไซต์](https://easycms.dev)
- **บทบาท:** สิทธิ์ของ field ย่อยใน group/array/blocks, กำหนดเจ้าของทีละหลายเอกสาร, ผู้ใช้หลายบทบาท
- **ความปลอดภัย:** pentest โดยภายนอก
- **Scale:** cache ใน Redis แบบเลือกใช้ถ้า load test บอกว่าจำเป็น, read replica, multi-region

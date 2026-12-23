# ผู้ใช้และการยืนยันตัวตน {#users-auth}

::: info หน้านี้สอนอะไร
ใคร login เข้าหน้า admin ได้ บทบาททำงานอย่างไร การสร้างผู้ใช้ และ session กับ token ยืนยันตัวตน request
จาก browser และแอปอื่นอย่างไร

**ควรอ่านก่อน:** [เริ่มใช้งาน](./getting-started)
:::

collection `users` ที่มีในตัวเก็บคนที่ใช้หน้า admin เช่น บรรณาธิการ ผู้เขียน นักพัฒนา ลูกค้าหรือสมาชิกของเว็บคุณ
ก็มีบัญชีในนี้ได้ในฐานะ[สมาชิกของเว็บ](./members) ซึ่งล็อกอินบนหน้าเว็บและเข้าหน้า admin ไม่ได้

## Collection users {#the-users-collection}

| Field | |
|---|---|
| `email` | ไม่ซ้ำกัน ใช้ login จัดเก็บเป็นตัวพิมพ์เล็ก |
| `name` | แสดงในหน้า admin (ไม่บังคับ) |
| `role` | หนึ่งใน `auth.roles` มีแต่ admin ที่เปลี่ยนได้ |
| `active` | ถ้าเอาเครื่องหมายออก จะ login ไม่ได้และทุก session ของคนนั้นจะหมดอายุ มีแต่ admin ที่เปลี่ยนได้ |
| `password` | เขียนได้อย่างเดียว: รับตอนสร้างและแก้ ไม่ถูกส่งคืน ยาวอย่างน้อย 8 ตัวอักษร |

เพิ่ม field กฎสิทธิ์ หรือ hook ของคุณเองได้โดยประกาศ collection `users` ระบบจะรวมเข้ากับของเดิม:

```ts
collections: [
  {
    slug: 'users',
    fields: [
      { name: 'phone', type: 'text' },
      { name: 'avatar', type: 'upload' },
    ],
  },
]
```

ค่าเริ่มต้น: ผู้ใช้ที่ login อ่านรายชื่อผู้ใช้ได้ admin สร้างและลบผู้ใช้ และผู้ใช้แก้ข้อมูลตัวเองได้
(แต่แก้ `role` หรือ `active` ของตัวเองไม่ได้)

## บทบาท {#roles}

```ts
auth: { roles: ['admin', 'editor', 'author'] } // ค่าเริ่มต้น: ['admin', 'editor']
```

ต้องมี `admin` เสมอ admin ทำได้ทุกอย่างรวมถึงจัดการผู้ใช้ บทบาทอื่นมีความหมายตาม
[กฎสิทธิ์](./access-control) ที่คุณเขียน เช่น:

```ts
{
  slug: 'posts',
  access: {
    read: () => true,
    // author สร้างได้, editor และ admin เผยแพร่ได้ทุกบทความ, author แก้ได้เฉพาะของตัวเอง
    create: ({ user }) => !!user,
    update: ({ user }) =>
      user?.role === 'author' ? { author: { equals: user.id } } : !!user,
    delete: ({ user }) => user?.role === 'admin' || user?.role === 'editor',
  },
}
```

ผู้ใช้ใหม่จะได้บทบาท `editor` ถ้ามีบทบาทนี้ (ไม่อย่างนั้นได้บทบาทสุดท้าย)

ถ้าต้องการให้ admin เพิ่มบทบาทและติ๊กเลือกสิทธิ์ของแต่ละบทบาทในหน้า admin ได้เองโดยไม่ต้องเขียนโค้ด ให้เปิด
[บทบาทและสิทธิ์จากหน้า admin](./roles) (`auth: { rbac: true }`) ส่วนการเข้าสู่ระบบด้วย Google, Microsoft,
GitHub หรือผู้ให้บริการ OpenID Connect อื่น ดูที่ [Single sign-on](./sso)

Easy CMS ไม่ยอมให้เปลี่ยนแปลงที่ทำให้ไม่เหลือ admin ที่ใช้งานอยู่ (ลบ ลดบทบาท หรือปิดใช้งาน admin คนสุดท้าย)
จึงไม่มีใครถูกล็อกออกจากระบบ

## สร้างผู้ใช้ {#creating-users}

- **admin คนแรก:** ถ้ายังไม่มีผู้ใช้ หน้า admin จะแสดงฟอร์มให้สร้าง ถ้าทำจาก terminal หรือใน CI ให้รัน
  `npx easy-cms admin:create` (ดู [CLI](./cli#admin-create))
- **คนอื่นๆ:** admin เพิ่มผู้ใช้ได้ที่ **ตั้งค่า → ผู้ใช้** ในหน้า admin หรือในโค้ด:

```ts
await cms.create('users', { email: 'ann@example.com', password: 'at least 8 chars', role: 'editor' })
```

รหัสผ่าน hash ด้วย scrypt และไม่ถูกส่งคืน

## ลืมรหัสผ่านและคำเชิญ {#forgotten-passwords-and-invitations}

<Screenshot name="reset-password" alt="ตั้งรหัสผ่านใหม่จากลิงก์ในอีเมล" />

เมื่อตั้งค่า [อีเมล](./email) แล้ว CMS จะส่งลิงก์สำหรับตั้งรหัสผ่านได้

- **ลืมรหัสผ่าน?** ในหน้า login ส่งลิงก์ที่ใช้ได้ครั้งเดียวภายใน 1 ชั่วโมง หน้านี้ตอบเหมือนกันทุกครั้ง
  ไม่ว่าอีเมลนั้นจะมีบัญชีหรือไม่ จึงใช้ตรวจไม่ได้ว่าใครมีบัญชี และรับคำขอได้ไม่กี่ครั้งต่ออีเมลและ IP
  ที่เกินจะถูกเพิกเฉย
- **คำเชิญ:** admin สร้างผู้ใช้โดยเว้นรหัสผ่านว่างไว้ ผู้ใช้จะได้อีเมลให้ตั้งรหัสผ่านเอง (ลิงก์ใช้ได้ 7 วัน)
  จึงไม่มีใครอื่นรู้รหัส
- **ส่งลิงก์ตั้งรหัสผ่านทางอีเมล** ในหน้าของผู้ใช้ จะส่งคำเชิญ หรือส่งลิงก์ตั้งรหัสใหม่ถ้ามีรหัสผ่านแล้ว

การตั้งรหัสผ่านจะออกจากระบบทุกเครื่องของบัญชีนั้น และ login ให้ในเบราว์เซอร์นี้ ส่วนการตั้งรหัสใหม่
จะตามด้วยอีเมลแจ้งว่า "รหัสผ่านของคุณถูกเปลี่ยนแล้ว"

ลิงก์จะชี้ไปที่ `serverURL` (เช่น `https://cms.example.com`) ซึ่ง production ต้องตั้ง เพราะ Host ของ
request ปลอมได้ และลิงก์ที่สร้างจาก Host อาจส่ง token ไปให้คนอื่น ตอนพัฒนาจะใช้ที่อยู่ของ request เอง
ถ้าไม่มี `email` หรือเป็น production ที่ไม่มี `serverURL` หน้า admin จะไม่แสดงลิงก์เหล่านี้ admin ตั้งรหัสให้เอง

```ts
export default defineConfig({
  serverURL: 'https://cms.example.com',
  email: smtp(),
  auth: {
    resetPasswordExpiration: 60 * 60, // วินาที ค่าเริ่มต้น 1 ชั่วโมง
    inviteExpiration: 7 * 24 * 60 * 60, // ค่าเริ่มต้น 7 วัน
    // ข้อความของคุณเอง ค่าเริ่มต้นเป็นภาษาอังกฤษหรือไทย (ตามภาษาของหน้า admin)
    emails: {
      invite: ({ user, url }) => ({
        subject: 'ยินดีต้อนรับสู่ทีมเนื้อหาของ Acme',
        text: `สวัสดี ${user.name ?? user.email} ตั้งรหัสผ่านได้ที่: ${url}`,
      }),
    },
  },
})
```

ผ่าน REST: `POST /api/cms/auth/forgot-password` พร้อม `{ email }` แล้ว
`POST /api/cms/auth/reset-password` พร้อม `{ token, password }` (ซึ่ง login ให้ด้วย)
ส่วน `GET /api/cms/auth/reset-password?token=…` ใช้ตรวจลิงก์ก่อน admin ส่งลิงก์ด้วย
`POST /api/cms/users/:id/password-link` ในโค้ดใช้ `cms.auth.requestPasswordReset({ email })` และ
`cms.auth.sendPasswordLink(userId)`

## รหัสผ่านที่เคยรั่ว {#breached-passwords}

```ts
auth: { breachedPasswords: true },
```

รหัสผ่านใหม่จะถูกเทียบกับรายการรหัสผ่านที่เคยรั่วของ [Have I Been Pwned](https://haveibeenpwned.com/Passwords) ถ้าอยู่ในรายการจะไม่รับ
**รหัสผ่านไม่ออกจาก server ของคุณ** ส่งไปแค่ 5 ตัวแรกจาก 40 ตัวของค่า SHA-1 ซึ่งซ้ำกับรหัสผ่านอื่นอีกหลายร้อยอัน
ถ้าติดต่อบริการไม่ได้ภายใน 3 วินาที ระบบจะรับรหัสผ่านและบันทึกใน log เปิดไว้ในโปรเจกต์ที่สร้างด้วย `create-easy-cms` และ starter
ที่อื่นปิดเป็นค่าเริ่มต้น ถ้า server ออกอินเทอร์เน็ตไม่ได้ ใช้ `{ url }` ชี้ไปที่สำเนาของ range API

## รหัส setup ของ admin คนแรก {#setup-code}

ตราบใดที่ยังไม่มี admin หน้า `/admin` จะให้สร้างคนแรก บน production จะถาม**รหัส setup** กันคนอื่นแย่งเว็บที่เพิ่ง deploy:

- `EASY_CMS_SETUP_CODE` ถ้าคุณตั้งไว้ (หรือ `auth.setupCode`)
- ถ้าไม่ได้ตั้ง server จะสร้างรหัสเองและเขียนใน log ตอนเริ่มทำงาน: `No admin exists yet … enter this setup code: 1A2B-3C4D-5E6F`
  ทุก server ของเว็บได้รหัสเดียวกัน

`auth.setupCode: false` คือไม่ถาม สำหรับเว็บที่คุณเข้าได้คนเดียว ส่วน `easy-cms admin:create` บน server ไม่ต้องใช้รหัส
เว็บที่มี admin แล้วไม่ได้รับผลกระทบ

## แอปยืนยันตัวตน {#authenticator-app}

ให้ระบบถามรหัส 6 หลักจากแอปในโทรศัพท์ของผู้ใช้ (TOTP) ร่วมกับรหัสผ่านได้ เช่น Google Authenticator, Microsoft Authenticator
หรือ 1Password

<Screenshot name="authenticator-app" alt="ตั้งค่าแอปยืนยันตัวตนในหน้าบัญชี" />

- **ทุกคนเปิดใช้เองได้** ที่ **บัญชีของฉัน → แอปยืนยันตัวตน**: กรอกรหัสผ่าน สแกน QR code แล้วกรอกรหัสที่แอปแสดง
  session อื่นของคนนั้นจะจบ และมีอีเมลแจ้ง
- **รหัสกู้คืน 10 รหัส** แสดงครั้งเดียว แต่ละรหัสใช้แทนแอปได้หนึ่งครั้ง และมีอีเมลแจ้งเมื่อถูกใช้ ระบบเก็บแค่ค่า hash
  สร้างชุดใหม่ได้ในหน้าบัญชี
- **รหัสใช้ได้ครั้งเดียว** รหัสผิดนับเป็นการ login ผิด ([จำกัดการ login](#login-limits)) คนที่รู้รหัสผ่านจึงทำให้บัญชีถูกล็อก
  ชั่วคราวได้ แต่เข้าไม่ได้

### role ที่ต้องใช้แอป {#required-roles}

```ts
auth: { totp: { requiredRoles: ['admin'] } },
```

หรือเลือก role ที่ **ตั้งค่า → Single sign-on** (ชื่อ **การเข้าสู่ระบบ** ถ้าโปรเจกต์ไม่มีผู้ให้บริการ)
[ซึ่งใช้แทนค่าใน config](./sso#who-can-sign-in) คนที่มี role เหล่านี้แต่ยังไม่มีแอปต้องตั้งค่าตอน login ครั้งถัดไปก่อนเข้าได้
ไม่มีช่วงผ่อนผัน: เมื่อกฎเริ่มใช้ session ที่เข้าด้วยรหัสผ่านของบัญชีที่ยังไม่มีแอปจะจบทันที และระบบบอกจำนวนก่อนบันทึก

ระบบถามรหัสทุกครั้งที่รหัสผ่านทำให้เกิด session คือ ตอน login หลัง "ลืมรหัสผ่าน" หรือคำเชิญ และบัญชีฉุกเฉิน ไม่มีผลกับ
[สมาชิกของเว็บ](./members) และ [API key](./api-keys) ถ้าใช้ [multi-tenant plugin](./multi-tenant) role ที่มีเฉพาะใน tenant เดียวก็นับด้วย

**กรณี [single sign-on](./sso)** ผู้ให้บริการเป็นคนถามขั้นที่สอง จึงต้องเปิดที่นั่น แล้วบอก CMS ด้วย `mfa` ของผู้ให้บริการ:
`mfa: true` เมื่อผู้ให้บริการถามเสมอ หรือ `mfa: 'claims'` ให้ตรวจ claim `amr` ทุกครั้งที่เข้าสู่ระบบ คนที่มี role เหล่านี้แต่ไม่ได้ใช้ขั้นที่สอง
จะเข้าไม่ได้ ถ้าไม่ตั้ง `mfa` จะเข้าได้ และ log ของ server จะบอกว่าไม่รู้ว่าใช้หรือไม่

### โทรศัพท์หาย {#lost-phone}

1. **ใช้รหัสกู้คืน** แทนรหัสจากแอป แล้วกด **ใช้โทรศัพท์เครื่องอื่น** ในหน้าบัญชี
2. **ผู้ดูแลระบบคนอื่น** เปิดผู้ใช้คนนั้นใน ตั้งค่า → ผู้ใช้ แล้วกด **รีเซ็ต** ผู้ใช้จะถูกออกจากระบบทุกเครื่อง ได้อีเมลแจ้ง และเข้าด้วย
   รหัสผ่าน ถ้า role ต้องใช้แอป จะได้ตั้งค่าแอปใหม่ตอนนั้น จึงต้องแน่ใจก่อนว่าเป็นเจ้าตัวขอจริง
3. **บน server** เมื่อไม่มีผู้ดูแลระบบคนอื่นเหลือ: [`easy-cms reset-totp <email>`](./cli#reset-totp)

ทุกการเปลี่ยนแปลงอยู่ใน [audit log](./audit-log)

## Session {#sessions}

การ login จะสร้าง session:

1. `POST /api/cms/auth/login` พร้อม `{ email, password }` จะตั้ง session cookie แบบ HttpOnly (ใช้ได้ 7 วัน
   ปรับด้วย `auth.tokenExpiration` เป็นวินาที) และคืน CSRF token
2. browser ส่ง cookie ไปเอง การเขียนข้อมูลต้องส่ง CSRF token ใน header `x-csrf-token` ด้วย
   (ดู [REST API](./rest-api#authentication))
3. `POST /api/cms/auth/logout` ปิดเฉพาะ session นี้

**session ของทีมงานจบเมื่อไม่ได้ใช้ 24 ชั่วโมง** (`auth.idleTimeout` เป็นวินาที ตั้ง `false` ถ้าไม่ต้องการ) ภายในอายุ 7 วันเดิม
หน้า admin ที่เปิดทิ้งไว้โดยไม่มีใครแตะไม่นับว่าใช้ ส่วนสมาชิกของเว็บอยู่ในระบบได้ครบ `tokenExpiration`
การเปลี่ยนรหัสผ่านหรือการปิดใช้งานผู้ใช้จะปิดทุก session ของคนนั้น การยกเลิกเชื่อมผู้ให้บริการจะปิด session ที่เข้าด้วยผู้ให้บริการนั้น

### เครื่องที่เข้าสู่ระบบอยู่ {#your-sessions}

**บัญชีของฉัน → เครื่องที่เข้าสู่ระบบอยู่** แสดง session ของคุณพร้อมเบราว์เซอร์และเวลาที่ใช้ล่าสุด เลือกปิดทีละอันหรือปิดเครื่องอื่นทั้งหมดได้
ผ่าน REST: `GET /auth/sessions`, `DELETE /auth/sessions/:id` และ `DELETE /auth/sessions` (เครื่องอื่นทั้งหมด) ระบบไม่เก็บ IP ไว้กับ session

### ยืนยันว่าเป็นคุณ {#confirm}

การเปลี่ยนบางอย่างทำให้คนอื่นเข้าบัญชีได้ถาวร แค่มี session เปิดอยู่จึงไม่พอ ได้แก่ การเชื่อมหรือยกเลิกเชื่อมผู้ให้บริการ การตั้งรหัสผ่านครั้งแรก
และการปิด session ทำได้ภายใน 10 นาทีหลังเข้าสู่ระบบ หลังจากนั้น API ตอบ `403` พร้อมรหัส `CONFIRM_REQUIRED` และหน้า admin
จะถามรหัสผ่าน (และรหัสจากแอป): `POST /auth/confirm` พร้อม `{ password, code }` บัญชีที่ไม่มีรหัสผ่านให้เข้าสู่ระบบกับผู้ให้บริการอีกครั้ง
เจ้าของบัญชีได้อีเมลเมื่ออีเมลหรือรหัสผ่านเปลี่ยน หรือมีการเชื่อมหรือยกเลิกเชื่อมผู้ให้บริการ (`auth.emails.account`)

ผู้ใช้ที่เปลี่ยนรหัสผ่านหรืออีเมลของ**ตัวเอง** ต้องส่งรหัสผ่านปัจจุบันด้วย (`PATCH /api/cms/users/<id>` พร้อม
`{ password, currentPassword }` และ `currentCode` ถ้าใช้[แอปยืนยันตัวตน](#authenticator-app)) คนที่ได้ session ไปจึงล็อกเจ้าของออกไม่ได้ admin ที่แก้ให้คนอื่นไม่ต้องส่ง บัญชีที่ไม่มีรหัสผ่าน
(ใช้ single sign-on อย่างเดียว) เปลี่ยนอีเมลเองไม่ได้ ต้องให้ admin เปลี่ยน

### Token สำหรับแอปอื่น {#tokens-for-other-apps}

สคริปต์และแอปบน origin อื่นส่ง session token แทน cookie ได้:

```bash
curl -s -X POST https://example.com/api/cms/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"bot@example.com","password":"…"}' -c cookies.txt
# ใช้ค่า cookie ของ session จาก cookies.txt: __Host-ecms-session เมื่อเป็น HTTPS
# หรือ ecms-session เมื่อเป็น HTTP ตอนพัฒนา
curl https://example.com/api/cms/posts?draft=true -H "Authorization: Bearer $TOKEN"
```

request ที่ใช้ `Authorization: Bearer` ไม่ต้องใช้ CSRF token สำหรับสคริปต์และแอป ควรใช้
[API key](./api-keys) แทน เพราะไม่หมดอายุตาม session และจำกัดสิทธิ์ให้เท่าที่แอปต้องใช้ได้

### จำกัดการ login {#login-limits}

ถ้า login ล้มเหลวครบ `auth.maxLoginAttempts` ครั้ง (5) ภายใน `auth.lockWindow` วินาที (15 นาที) ต่อ email
(และ IP ถ้า adapter รู้) การ login จะตอบ `429` และปลดล็อกเองเมื่อครบเวลา ถ้าไม่รู้ IP ของ client จะนับต่อ email
อย่างเดียว ใครก็ล็อกบัญชีคนอื่นได้ชั่วคราว ดู `trustProxy` ใน[ความปลอดภัย](./security)

มียอดรวมอีกสองแบบ เท่ากับ 20 เท่าของค่านี้ (100 ครั้ง) ไว้หยุดการเดารหัสที่กระจายหลาย email หรือหลายที่อยู่:

- **เครือข่ายเดียว** ที่เกินยอด จะได้ `429` กับทุก email โดยเครือข่าย IPv6 (/64) นับเป็น client เดียว
- **email เดียว** ที่เกินยอด จะลองได้เครือข่ายละหนึ่งครั้งแทนห้าครั้ง เจ้าของบัญชีจึงยังเข้าได้ถ้าใส่รหัสผ่านถูก

## ผู้ใช้ในหน้าเว็บ {#the-user-in-your-pages}

```ts
const user = await useEasyCMSUser(event) // Nuxt ใน server route
const user = await getEasyCMSUser(config) // Next.js ใน server component หรือ route
```

ทั้งสองคืนผู้ใช้ของหน้า admin ที่ login อยู่ หรือ `null` ส่งให้ Local API เพื่อใช้สิทธิ์ของคนนั้น
เช่น ให้บรรณาธิการเห็นฉบับร่าง:

```ts
const { docs } = await cms.find('posts', { user, overrideAccess: false, draft: user !== null })
```

## การตั้งค่า {#settings}

| ตัวเลือก | ค่าเริ่มต้น | |
|---|---|---|
| `auth.roles` | `['admin', 'editor']` | บทบาทที่ผู้ใช้มีได้ ต้องมี `admin` |
| `auth.tokenExpiration` | 7 วัน | อายุของ session เป็นวินาที |
| `auth.idleTimeout` | 24 ชั่วโมง | session ของทีมงานจบเมื่อไม่ได้ใช้กี่วินาที `false` คือไม่จบ |
| `auth.breachedPasswords` | `false` | ไม่รับ[รหัสผ่านที่เคยรั่ว](#breached-passwords) |
| `auth.setupCode` | `EASY_CMS_SETUP_CODE` | [รหัสของ admin คนแรก](#setup-code) |
| `auth.maxLoginAttempts` | `5` | จำนวนครั้งที่ login ผิดได้ภายใน `lockWindow` |
| `auth.lockWindow` | 15 นาที | เป็นวินาที |
| `auth.trustedOrigins` | `[]` | origin อื่นที่ส่ง request ด้วย cookie ได้ |
| `auth.resetPasswordExpiration` | 1 ชั่วโมง | ลิงก์ "ลืมรหัสผ่าน" ใช้ได้นานเท่าไร หน่วยวินาที |
| `auth.inviteExpiration` | 7 วัน | ลิงก์คำเชิญใช้ได้นานเท่าไร หน่วยวินาที |
| `auth.totp` | — | `{ requiredRoles }`: role ที่ต้องใช้[แอปยืนยันตัวตน](#authenticator-app) |
| `auth.emails` | — | `{ resetPassword, invite, passwordChanged, totp }`: ข้อความอีเมลของคุณเอง |

## ขั้นต่อไป {#next-steps}

- [การควบคุมสิทธิ์](./access-control): แต่ละบทบาทอ่านและแก้อะไรได้
- [ความปลอดภัย](./security): ระบบป้องกันอะไรให้ และเช็กลิสต์ก่อนขึ้นระบบจริง

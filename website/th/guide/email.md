# อีเมล {#email}

::: info หน้านี้สอนอะไร
Easy CMS ส่งอีเมลอย่างไร (สำหรับ[ลิงก์ตั้งรหัสผ่าน](./auth#forgotten-passwords-and-invitations) [ฟอร์ม](./forms) และ hook ของคุณเอง) วิธีเชื่อม SMTP และจะเกิดอะไรขึ้นเมื่อส่งไม่สำเร็จ

**ควรอ่านก่อน:** [การตั้งค่า](./configuration)
:::

Easy CMS ไม่ส่งอีเมลจนกว่าคุณจะใส่ **email adapter** ใน config จากนั้น CMS จะใช้ส่งลิงก์ลืมรหัสผ่านและคำเชิญ
plugin อย่าง form builder ใช้ส่งการแจ้งเตือน และโค้ดของคุณก็ใช้ได้ผ่าน `cms.sendEmail()`

## SMTP {#smtp}

`@easy-cms/email-smtp` ส่งผ่าน SMTP server ใดก็ได้: Gmail หรือ Google Workspace, Amazon SES, Resend, Mailgun,
Postmark หรือ server ของคุณเอง

```bash [pm]
npm install @easy-cms/email-smtp
```

```ts
import { smtp } from '@easy-cms/email-smtp'

export default defineConfig({
  // …
  email: smtp({ from: 'My Site <no-reply@example.com>' }),
})
```

```bash [.env]
SMTP_HOST=smtp.resend.com
SMTP_PORT=465
SMTP_USER=resend
SMTP_PASSWORD=re_…
```

| ตัวเลือก | ค่าเริ่มต้น | |
|---|---|---|
| `host` | `SMTP_HOST` | SMTP server |
| `port` | `SMTP_PORT` หรือ `587` | |
| `secure` | `true` เมื่อใช้ port 465 | ใช้ TLS ตั้งแต่ต้น port อื่นจะอัปเกรดด้วย STARTTLS |
| `requireTLS` | `true` ยกเว้น host ภายในที่ไม่ใช่ port 587 | ไม่ยอมส่งถ้าการเชื่อมต่ออัปเกรดด้วย STARTTLS ไม่ได้ (ไม่ใช้เมื่อเปิด `secure`) ตั้ง `false` สำหรับ server ที่ไม่มี TLS ซึ่งรหัสผ่านและอีเมลจะส่งผ่านเครือข่ายแบบอ่านได้ |
| `user`, `password` | `SMTP_USER`, `SMTP_PASSWORD` | |
| `from` | `SMTP_FROM` | ผู้ส่งเมื่อข้อความไม่ได้ระบุ |
| `transport` | — | ตัวเลือกอื่นของ [nodemailer](https://nodemailer.com/smtp/) (pooling, DKIM…) |

ค่าเหล่านี้ถูกอ่านตอนส่งอีเมลฉบับแรก config จึงโหลดได้แม้ยังไม่มีค่า เช่น ตอน build

::: tip ไม่ให้เข้ากล่องสแปม
ส่งจากที่อยู่อีเมลบนโดเมนของคุณเอง และตั้ง SPF, DKIM และ DMARC กับผู้ให้บริการ อีเมลจาก `@gmail.com`
ที่ส่งผ่าน server อื่นมักเข้ากล่องสแปม
:::

## ตรวจการตั้งค่า {#checking-the-settings}

<Screenshot name="email-settings" alt="ตั้งค่า → อีเมล: ค่า SMTP ที่ใช้อยู่และการส่งอีเมลทดสอบ" />

admin เปิด **ตั้งค่า → อีเมล** ในหน้า admin ได้ หน้านี้แสดง adapter และค่าที่ใช้อยู่ พร้อมที่มาของแต่ละค่า (`SMTP_HOST`,
`smtp({ from })`…) รวมถึง `requireTLS` รหัสผ่านแสดงแค่ว่าตั้งไว้หรือยัง ถ้าจะเปลี่ยนค่า ให้แก้ environment variable หรือ config แล้ว restart

- **ตรวจการเชื่อมต่อ** เชื่อมต่อและ login เข้า SMTP server โดยไม่ส่งอีเมล
- **ส่งอีเมลทดสอบ** ส่งทันทีหนึ่งฉบับ ไม่ผ่านคิว ถึงตัวคุณเองหรือที่อยู่อื่น (ไม่เกิน 5 ครั้งใน 10 นาที)
  ถ้าใช้ `consoleEmail()` จะไม่มีอีเมลถูกส่ง หน้านี้จะบอกว่าอีเมลไปอยู่ใน log ของ server และคำตอบก็บอกเช่นกัน
  (`{ "ok": true, "logged": true }`) เหมือนกับ adapter อื่นที่ `describe()` บอกว่า `delivery: log`

ทั้งสองแสดงคำตอบจาก server พร้อมคำแนะนำสำหรับความผิดพลาดที่พบบ่อย: user หรือรหัสผ่านผิด (Gmail ต้องใช้ app password),
port กับ `secure` ไม่ตรงกัน (465 คือ TLS ตั้งแต่เริ่ม 587 คือ STARTTLS) ติดต่อ server ไม่ได้ หรือ server ไม่ยอมรับผู้ส่ง

## ตอนพัฒนา {#in-development}

`consoleEmail()` พิมพ์อีเมลแต่ละฉบับลง log ของ server แทนการส่งจริง:

```ts
import { consoleEmail, defineConfig } from '@easy-cms/core'
import { smtp } from '@easy-cms/email-smtp'

export default defineConfig({
  email: process.env.SMTP_HOST ? smtp() : consoleEmail(),
})
```

## ผู้ให้บริการอีเมลในหน้า admin {#providers}

เมื่อใช้ `@easy-cms/plugin-email` admin เชื่อมต่อ **Resend**, **Postmark** หรือ **Brevo** (และเซิร์ฟเวอร์
**SMTP** ใดก็ได้ด้วย `smtpProvider`) ได้ที่ **ตั้งค่า → Integrations → อีเมล** แล้วเลือกว่าจะใช้บัญชีไหนส่งอีเมลของเว็บ
ค่า `email` ใน config (ถ้าตั้งไว้) ยังเป็นค่าเริ่มต้น กด **ใช้ค่าจากโค้ด** เพื่อกลับไปใช้ค่านั้น

```bash [pm]
npm install @easy-cms/plugin-email
```

```ts
import { smtp, smtpProvider } from '@easy-cms/email-smtp'
import { emailPlugin, emailProviders } from '@easy-cms/plugin-email'

export default defineConfig({
  email: smtp(), // ไม่บังคับ: ใช้จนกว่า admin จะเลือกผู้ให้บริการ
  plugins: [emailPlugin({ providers: [...emailProviders, smtpProvider] })],
})
```

1. **เชื่อมต่อ**: กรอก API key (หรือ host, user และรหัสผ่านของเซิร์ฟเวอร์ SMTP) และผู้ส่ง ซึ่งต้องอยู่บนโดเมนที่ยืนยันกับผู้ให้บริการแล้ว
   ระบบตรวจ key ก่อน และเก็บแบบเข้ารหัส
2. **ใช้ส่งอีเมล**: ระบบส่งอีเมลทดสอบถึงคุณด้วยบัญชีนั้น เว็บจะเปลี่ยนไปใช้ก็ต่อเมื่อผู้ให้บริการรับอีเมลแล้วเท่านั้น
   ถ้าโดเมนยังไม่ได้ยืนยันก็จะไม่มีอะไรเปลี่ยน ทุกเซิร์ฟเวอร์เปลี่ยนตามภายใน 1 นาที
3. บัญชีที่ใช้ส่งอยู่ลบหรือปิดไม่ได้ ต้องเลือกบัญชีอื่นหรือค่าจากโค้ดก่อน

เฉพาะ admin ของทั้งเว็บที่เลือกได้ และ audit log บันทึกว่าใครเปลี่ยน อีเมลที่รอส่งซ้ำจะส่งด้วยผู้ให้บริการที่ใช้อยู่ตอนส่งซ้ำ

| ผู้ให้บริการ | สิ่งที่ต้องกรอก | Webhook |
|---|---|---|
| Resend {#resend} | API key (`re_…`) และ signing secret ของ webhook (`whsec_…`) | `email.delivered`, `email.bounced`, `email.complained` พร้อมลายเซ็น (Svix) |
| Postmark {#postmark} | Server API token, message stream (ค่าเริ่มต้น `outbound`) | Delivery, Bounce, Spam Complaint |
| Brevo {#brevo} | API key (`xkeysib-…`) | Delivered, Hard bounce, Soft bounce, Complaint |
| SMTP | Host, port, user, รหัสผ่าน | — |

### ผลหลังส่ง {#delivery-events}

แต่ละบัญชีของ Resend, Postmark และ Brevo มี **URL ของ webhook** ให้นำไปเพิ่มที่ผู้ให้บริการพร้อม event ตามตาราง
ส่วนลับใน URL ระบุบัญชี (เปลี่ยนเมื่อเปลี่ยน `secret`) และคำขอจาก Resend ตรวจกับ signing secret ด้วย
บันทึกอีเมลจะแสดงว่าแต่ละฉบับ **ถึงแล้ว**, **ตีกลับ** หรือ **ถูกแจ้งเป็นสแปม** และกรองตามผลได้
การตีกลับชั่วคราว (เช่น กล่องจดหมายเต็ม) ไม่ถูกบันทึก

### รายการระงับ {#suppressions}

ที่อยู่ที่ตีกลับถาวร หรือเจ้าของแจ้งสแปม จะอยู่ในรายการที่ **ตั้งค่า → อีเมล** และไม่ได้รับอีเมลอีก บันทึกอีเมลแสดงว่า **ไม่ได้ส่ง**
admin เพิ่มและเอาที่อยู่ออกได้ อีเมลที่ผู้ใช้ขอเอง (รีเซ็ตรหัสผ่าน คำเชิญ ยืนยันอีเมล) ยังส่งถึงที่อยู่ที่เคยแจ้งสแปม
แต่ไม่ส่งถึงที่อยู่ที่ตีกลับ เพราะรับไม่ได้อยู่แล้ว

รายการนี้คือตารางภายใน `email-suppressions` ที่สร้างพร้อมอีเมล (ดู [การอัปเกรด](./upgrading))
`email.bounced` และ `email.complained` เป็น [system event](./webhooks#when-something-fails) ถ้าใช้ `@easy-cms/plugin-notify`
ให้เลือก event เหล่านี้ในแชตที่ต้องการรับแจ้ง

### เขียนผู้ให้บริการเอง {#your-own-provider}

```ts
import { defineEmailProvider } from '@easy-cms/plugin-email'

export const myProvider = defineEmailProvider({
  id: 'my-provider',
  label: 'My provider',
  fields: [{ name: 'apiKey', label: 'API key', required: true, secret: true }],
  create: (values) => ({
    async send(message) {
      // values.apiKey, values.from… คืนรหัสอีเมลของผู้ให้บริการ
      return { id: '…' }
    },
  }),
  // ไม่บังคับ: ตรวจ key และอ่าน webhook ของผู้ให้บริการ
  test: async (values) => ({ ok: true }),
  events: (request, values) => [{ id: '…', type: 'bounced', address: 'a@x.co' }],
})
```

## ส่งจากโค้ดของคุณ {#sending-from-your-code}

```ts
await cms.sendEmail({
  to: 'editor@example.com',
  subject: `มีความคิดเห็นใหม่ใน ${post.title}`,
  text: comment.body,
  html: `<p>${escapeHtml(comment.body)}</p>`, // escapeHtml จาก @easy-cms/richtext
})
```

`to`, `cc` และ `bcc` รับที่อยู่เดียวหรือเป็นรายการ ส่วน `from` และ `replyTo` ไม่บังคับ อะไรที่มาจากผู้เข้าชมต้อง escape
ก่อนใส่ใน `html`

## เข้าคิวและส่งซ้ำ {#queued-and-retried}

`sendEmail` จบเมื่ออีเมลถูกบันทึกลงฐานข้อมูลแล้ว (collection ภายใน `email-deliveries`) แล้วส่งเบื้องหลัง ถ้าส่งไม่สำเร็จ
(SMTP ล่ม หรือเกินโควตา) จะลองใหม่หลัง 1 นาที, 5 นาที, 30 นาที, 2, 6 และ 12 ชั่วโมง แล้วจึงบันทึกว่าล้มเหลว
การลองใหม่ทำงานพร้อม[งานที่ตั้งเวลาไว้](./drafts#scheduled-publishing): ทุกนาทีบน server ที่รันต่อเนื่อง หรือจาก cron
ของคุณ (`GET <api>/jobs/run`)
admin ดูอีเมลที่ส่งไม่สำเร็จได้ที่ **ตั้งค่า → การส่ง** กดส่งซ้ำหรือลบได้ และจะถูกลบอัตโนมัติเมื่อเกิน 30 วัน

บน serverless ให้เรียก `await cms.flushEmails()` ก่อนฟังก์ชันจะจบ หรือปล่อยให้ cron ส่งฉบับที่ยังค้างอยู่

ตารางนี้ถูกสร้างเฉพาะเมื่อตั้ง `email` (หรือติดตั้ง `@easy-cms/plugin-email`) ให้สร้าง migration ด้วย (`easy-cms migrate:create email`)

## บันทึกอีเมล {#the-email-log}

**ตั้งค่า → Email** แสดงอีเมลทุกฉบับใน 30 วันที่ผ่านมา ฉบับใหม่สุดอยู่บน: เวลา ผู้รับ (bcc บอกแค่จำนวน ไม่บอกว่าใคร)
หัวเรื่อง ประเภท และสถานะ (ส่งแล้ว, รอส่งพร้อมจำนวนครั้งที่ลอง หรือส่งไม่สำเร็จพร้อมเหตุผล) ค้นหาตามผู้รับหรือหัวเรื่อง
หรือกรองตามสถานะและประเภทได้ เฉพาะผู้ดูแลทั้งระบบที่เห็น

บันทึกนี้ไม่เก็บเนื้อหาอีเมล เพราะลิงก์รีเซ็ตรหัสผ่านและคำเชิญใช้เข้าสู่ระบบได้ และฟอร์มมีข้อมูลที่ผู้เยี่ยมชมกรอก ประเภทมาจาก
`tag` ในข้อความ ของ Easy CMS เองคือ `password-reset`, `invite`, `password-changed`, `verify-email`, `member-added`,
`order:confirmation`, `order:new`, `order:paid` และ `form:<ฟอร์ม>` ส่วนอีเมลที่คุณส่งเองใส่ `tag` ได้ (ไม่ถูกส่งไปกับอีเมล)

```ts
emailLog: { keepDays: 90 }, // ค่าเริ่มต้น 30 วัน; `false` ไม่เก็บบันทึก
```

บันทึกอยู่ในตารางภายใน `email-log` ซึ่งสร้างเมื่อตั้ง `email` ต้องสร้าง migration (ดู[การอัปเกรด](./upgrading))
อีเมลทดสอบจากหน้าตั้งค่า → Email ไม่อยู่ในบันทึก

## เขียน adapter เอง {#your-own-adapter}

adapter คือ object ที่มี `send()` เช่น ใช้ HTTP API แทน SMTP:

```ts
import type { EmailAdapter } from '@easy-cms/core'

const resend: EmailAdapter = {
  // แสดงให้ admin เห็นบนแดชบอร์ด (กล่องระบบ)
  name: 'resend',
  from: 'My Site <no-reply@example.com>',
  async send(message) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: message.from,
        to: message.to,
        cc: message.cc,
        bcc: message.bcc,
        reply_to: message.replyTo,
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    })
    // throw เพื่อให้อีเมลถูกส่งซ้ำภายหลัง
    if (!response.ok) throw new Error(`Resend answered ${response.status}`)
  },
  // ไม่บังคับ สำหรับ ตั้งค่า → อีเมล: สิ่งที่จะแสดง (ห้ามมีความลับ) และการตรวจการเชื่อมต่อ
  describe: () => [{ key: 'from', value: 'My Site <no-reply@example.com>' }],
  async verify() {
    const response = await fetch('https://api.resend.com/domains', {
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    })
    if (!response.ok) throw new Error(`Resend answered ${response.status}`)
  },
}
```

## ขั้นต่อไป {#next-steps}

- [ฟอร์ม](./forms): แจ้งเตือนเมื่อมีคนส่งฟอร์ม
- [การ deploy](./deployment): ตั้งค่าตัวแปร SMTP บน host

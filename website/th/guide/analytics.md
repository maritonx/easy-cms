# Analytics และความยินยอม {#analytics-consent}

::: info หน้านี้สอนอะไร
ติดตั้ง Google Tag Manager ให้เว็บไซต์จากหน้า admin ขอความยินยอมจากผู้เข้าชมตามที่ PDPA และ GDPR กำหนด
(Consent Mode v2) และเก็บหลักฐานการเลือกไว้

**ควรอ่านก่อน:** [Plugins](./plugins)
:::

::: warning ทดลอง (experimental)
plugin นี้อยู่ในขั้นทดลอง ใช้เลขเวอร์ชันเดียวกับ Easy CMS ส่วนอื่น แต่ option, endpoint และข้อมูลยังอาจเปลี่ยนใน
minor release ได้ แม้หลัง 1.0 เพราะไม่อยู่ใต้[สัญญาความเสถียร](./versioning#experimental) changelog และ
[คู่มืออัปเกรด](./upgrading) จะบอกว่าเปลี่ยนอะไร
:::

`@easy-cms/plugin-analytics` ใส่ Google Tag Manager ให้ทุกหน้าด้วย script ตัวเดียว ตั้งค่าที่
**Settings → Analytics และความยินยอม** ทีมการตลาดเปลี่ยน container หรือข้อความ banner ได้โดยไม่ต้อง deploy
และแท็กจะยิงก็ต่อเมื่อผู้เข้าชมยินยอมแล้ว

```bash [pm]
npm install @easy-cms/plugin-analytics
```

```ts
import { defineConfig } from '@easy-cms/core'
import { analyticsPlugin } from '@easy-cms/plugin-analytics'

export default defineConfig({
  // …
  plugins: [analyticsPlugin({ defaults: { gtm: process.env.GTM_ID } })],
})
```

`defaults.gtm` ใช้จนกว่า admin จะบันทึกการตั้งค่า ไม่ใส่ก็ได้ถ้าจะตั้ง container ในหน้า admin อย่างเดียว

## ใส่ script ในหน้าเว็บ {#the-script}

ทุกอย่างทำงานจาก script ตัวเดียวที่ API เสิร์ฟ คือ `<api>/analytics.js` ซึ่งตั้งค่าความยินยอมเริ่มต้น แสดง banner
โหลด Tag Manager และสร้าง `easyConsent` กับ `easyAnalytics`

::: code-group

```ts [Nuxt]
// ไม่ต้องทำอะไร: module ใส่ script ให้ทุกหน้าเมื่อติดตั้ง plugin
```

```tsx [Next.js: app/layout.tsx]
import { EasyAnalytics } from '@easy-cms/next/analytics'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body>
        {children}
        <EasyAnalytics />
      </body>
    </html>
  )
}
```

```html [เว็บอื่น]
<script src="https://cms.example.com/api/cms/analytics.js" async></script>
```

:::

สิ่งที่เปลี่ยนในหน้า admin จะถึงหน้าเว็บภายในหนึ่งนาที (script ถูก cache ไว้ 60 วินาที)

**ไม่โหลดในหน้า admin และ preview:** ใน live preview ของหน้า admin และหน้าที่เปิดด้วย `?preview=` script จะไม่โหลดอะไรเลย
การเข้าชมของผู้แก้เนื้อหาจึงไม่ไปปนในรายงาน

## การตั้งค่า {#settings}

**Settings → Analytics และความยินยอม** มี:

| การตั้งค่า | |
|---|---|
| Google Tag Manager container | `GTM-XXXXXXX` ว่างไว้: ไม่โหลด Tag Manager แต่ banner และ `dataLayer` ยังทำงาน |
| แสดง banner ขอความยินยอม | ปิดเมื่อใช้เครื่องมือขอความยินยอมของคุณเอง (ดูด้านล่าง) |
| หัวข้อ, ข้อความของ banner | ว่างไว้: ใช้ข้อความในตัว เป็นภาษาไทยหรืออังกฤษตามหน้าเว็บ |
| หน้านโยบายความเป็นส่วนตัว | ลิงก์จาก banner เช่น `/privacy` |
| ขอความยินยอม | ทุกประเทศ (แนะนำ) หรือเฉพาะ EU/EEA, สหราชอาณาจักร, สวิตเซอร์แลนด์ และไทย |
| เก็บบันทึกความยินยอม, เก็บไว้ (วัน) | ดู[บันทึกความยินยอม](#consent-records) เปิดเป็นค่าเริ่มต้น 730 วัน |

เมื่อใช้[หลายภาษา](./localization) หัวข้อ ข้อความ และหน้านโยบายมีค่าแยกต่อภาษา เมื่อใช้[multi-tenant](./multi-tenant)
ใส่ `analytics` ใน `globals` และ `consent-records` ใน `collections` ของ plugin แต่ละเว็บจะมี container, banner
และบันทึกของตัวเอง

## ความยินยอม {#consent}

script ใช้ [Consent Mode v2](https://developers.google.com/tag-platform/security/guides/consent) ของ Google:
ทุกอย่าง**ปฏิเสธ**ไว้จนกว่าผู้เข้าชมจะเลือก แท็กของ Google จึงไม่ใช้คุกกี้ก่อนหน้านั้น

| ใน banner | Consent Mode |
|---|---|
| จำเป็น (เปิดอยู่เสมอ) | ไม่มี: ใช้จำการเลือก |
| การวิเคราะห์ | `analytics_storage` |
| การตลาด | `ad_storage`, `ad_user_data`, `ad_personalization` |

banner มีปุ่ม **ยอมรับทั้งหมด** และ **ปฏิเสธทั้งหมด** อยู่คู่กันและเด่นเท่ากัน และมี **ตั้งค่า** สำหรับเลือกรายหมวด
การเลือกเก็บไว้ 12 เดือนในคุกกี้ของเว็บเอง ชื่อ `easy_consent` ถ้าเปลี่ยนหัวข้อ ข้อความ หรือหน้านโยบายของ banner
ทุกคนจะถูกถามใหม่

ให้ผู้เข้าชมเปลี่ยนใจได้จาก element ใดก็ได้ที่มี `data-easy-consent` เช่นใน footer:

```html
<a href="#" data-easy-consent>ตั้งค่าคุกกี้</a>
```

banner ใช้สีของคุณจากตัวแปร CSS: `--easy-consent-accent`, `--easy-consent-bg` และ `--easy-consent-fg`

### ใช้เครื่องมือขอความยินยอมของคุณเอง {#own-consent-tool}

ใช้ Cookiebot, OneTrust หรือ banner ที่ทำเอง ให้ปิด **แสดง banner ขอความยินยอม** ค่าเริ่มต้นยังเป็นปฏิเสธ และเครื่องมือของคุณ
ให้ความยินยอมด้วย `gtag('consent', 'update', …)` ซึ่งส่วนใหญ่ทำอยู่แล้ว หรือด้วย:

```js
window.easyConsent.set({ analytics: true, marketing: false })
window.easyConsent.get() // { analytics: true, marketing: false } หรือ null ก่อนเลือก
```

## บันทึกความยินยอม {#consent-records}

PDPA และ GDPR ให้คุณแสดงได้ว่าผู้เข้าชมยินยอม ทุกการเลือกเก็บไว้ใน **บันทึกความยินยอม**: ID สุ่ม (ตัวเดียวกับในคุกกี้ของผู้เข้าชม)
หมวดที่เลือก เวอร์ชันของ banner และเวลา ไม่เก็บ IP และไม่มีอะไรที่ระบุตัวบุคคล admin อ่านได้ แต่ไม่มีใครแก้ได้
และจะถูกลบเมื่อครบจำนวนวันที่ตั้งไว้

## Event {#events}

Easy CMS ส่ง event เข้า `dataLayer` ของ Tag Manager ด้วย
[ชื่อตามมาตรฐาน GA4](https://developers.google.com/analytics/devguides/collection/ga4/reference/events)
แท็ก GA4 ใน Tag Manager จึงรับได้เลยโดยไม่ต้องเขียนโค้ดในเว็บ ส่วน Consent Mode ตัดสินว่าแท็กจะส่งอะไรต่อ

| Event | เมื่อไหร่ | ข้อมูล |
|---|---|---|
| `generate_lead` | ส่ง [`<easy-form>`](./forms) สำเร็จ | `form_id`: slug ของฟอร์ม |
| `login`, `sign_up` | ลูกค้าเข้าสู่ระบบหรือสมัครผ่าน[client ของร้านค้า](./ecommerce) | `method: 'email'` |
| `view_item` | เรียก `shop.viewItem(product)` ในหน้าสินค้า | `ecommerce`: สินค้าและราคา |
| `add_to_cart`, `remove_from_cart` | ตะกร้าเปลี่ยน: เพิ่ม, เพิ่มหรือลดจำนวน, ลบ, ล้าง | `ecommerce`: สิ่งที่เปลี่ยน |
| `begin_checkout` | เรียก `shop.checkout()` | `ecommerce`: ตะกร้า |
| `purchase` | มีคำสั่งซื้อ (`checkout()` สำหรับโอนเงิน, `confirm()` หลังจ่ายด้วยบัตร) ยกเว้นเมื่อใช้[GA4 จาก server](#server-purchases) | `ecommerce`: `transaction_id` (เลขคำสั่งซื้อ) และตะกร้า |
| `easy_consent` | ผู้เข้าชมเลือกใน banner | `consent: { analytics, marketing }` |

event ของร้านค้ามี `currency`, `value` และ `items` (`item_id`, `item_name`, `item_variant`, `price`, `quantity`)
เป็นหน่วยหลักของสกุลเงิน (บาท ไม่ใช่สตางค์) `purchase` ส่งครั้งเดียวต่อคำสั่งซื้อ รวมถึงตอนจ่ายด้วยบัตรแล้วกลับมาจากธนาคาร
ปิด event ของร้านค้าได้ด้วย `createShopClient({ analytics: false })` (หรือ option เดียวกันใน `ShopProvider` และ `provideShop`)

ส่ง event ของคุณเอง เช่น การค้นหา หรือการสมัครผ่านฟอร์มที่ทำเอง:

```js
window.easyAnalytics.track('search', { search_term: query })
window.easyAnalytics.track('sign_up', { method: 'email' })
```

## การซื้อจากฝั่ง server {#server-purchases}

หน้าเว็บรายงานการซื้อตอนสร้างคำสั่งซื้อ ก่อนลูกค้าจะโอนเงินจริง และเฉพาะเมื่อ Tag Manager โหลดได้ เชื่อม
**Google Analytics 4** ที่ Settings → Integrations (Analytics) เพื่อให้ server ส่งแทนผ่าน
[Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4) ของ GA4
เมื่อได้รับเงินจริง:

| ช่องใน Integration | หาได้ที่ |
|---|---|
| Measurement ID | Google Analytics → Admin → Data streams → web stream ของคุณ (`G-…`) |
| API secret | stream เดียวกัน → Measurement Protocol API secrets → Create |

ปุ่ม **Test** ตรวจทั้งสองค่ากับ server ตรวจสอบของ GA4 หรือตั้ง `GA4_MEASUREMENT_ID` และ `GA4_API_SECRET` ก็ได้

จากนั้น:

- ตอน checkout client ของร้านค้าส่ง ID ของ Google Analytics จากคุกกี้ `_ga` (client และ session) พร้อมความยินยอมของลูกค้า
  เก็บไว้กับคำสั่งซื้อ ให้พนักงานอ่านได้เท่านั้น และเก็บเฉพาะเมื่อลูกค้ายินยอมหมวด**การวิเคราะห์** ถ้าไม่ยินยอมจะไม่เก็บและไม่ส่งอะไรเลย
- เมื่อคำสั่งซื้อชำระแล้ว (`order.paid`: จ่ายบัตรสำเร็จ หรือพนักงานกดได้รับเงินโอนแล้ว) server ส่ง `purchase` และเมื่อคืนเงินส่ง `refund`
  ครั้งเดียวต่อคำสั่งซื้อ ใช้เลขคำสั่งซื้อเป็น `transaction_id` เป็นหน่วยหลักของสกุลเงิน ส่วน `ad_user_data` และ `ad_personalization`
  เป็นไปตามที่ลูกค้าเลือกหมวด**การตลาด**
- หน้าเว็บหยุดส่ง `purchase` เอง จึงไม่นับซ้ำ ส่วน event ของตะกร้าและการชำระเงินยังส่งตามเดิม
- ถ้า Google ไม่รับ (เครือข่ายล้ม หรือตอบ 5xx) job `analytics:ga4` จะลองใหม่หลัง 1, 5 และ 30 นาที ถ้ายังไม่ได้ Integration จะแสดง error

## นำเข้ายอดวิวจากระบบอื่น {#views-import}

[ยอดวิว](/guide/analytics#views) เริ่มนับตั้งแต่วันที่ใส่ `views` ส่วนยอดที่เครื่องมืออื่นนับไว้ก่อนหน้า (Umami, Plausible, GA…)
นำเข้าได้ด้วย `easy-cms analytics:import` จากไฟล์ CSV ที่เป็นยอดรายวันของแต่ละเอกสาร

```csv
collection,slug,locale,day,views,uniques
posts,hello-world,,2026-11-02,41,35
posts,hello-world,,2026-11-03,18,16
```

- `collection` ต้องอยู่ใน `views.collections`
- `slug` หรือ `doc` คือ slug หรือ id ของเอกสาร ถ้าใช้ slug จะสร้างไฟล์ได้โดยไม่ต้องต่อฐานข้อมูล แค่แปลงจาก path ในรายงานของเครื่องมือเดิม
- `locale` ต้องเป็น locale ของเว็บ ถ้าเว็บไม่มี locale ให้เว้นว่าง
- `day` เป็น `YYYY-MM-DD` ตาม `views.timeZone` และต้องไม่เกินวันนี้
- `views` และ `uniques` (ไม่ใส่ก็ได้ และต้องไม่เกิน `views`) คือยอดของวันนั้น

```bash
npx easy-cms analytics:import views.csv --dry-run
npx easy-cms analytics:import views.csv
```

ถ้าไม่ระบุไฟล์ คำสั่งจะอ่านจาก standard input เช่น `docker compose exec -T web npx easy-cms analytics:import < views.csv`
คำสั่งตรวจทุกบรรทัดก่อนเขียน ถ้ามีปัญหา เช่น ไม่มี slug นั้น หรือวันที่ไม่ถูกต้อง จะแสดงทุกปัญหาพร้อมเลขบรรทัด และไม่นำเข้าอะไรเลย
ส่วน `--dry-run` แสดงว่าแต่ละบรรทัดจะทำอะไร โดยยังไม่เขียน

แต่ละบรรทัด**ตั้งค่า**ยอดของวันนั้น ยอดรวมตลอดกาลและช่อง `views` ของเอกสารจะอัปเดตตามทันที รันไฟล์เดิมซ้ำแล้วผลเหมือนเดิม
วันที่มียอดอื่นอยู่แล้ว (Easy CMS นับไว้ หรือเคยนำเข้า) จะถูกเก็บไว้และแจ้งให้ทราบ เว้นแต่สั่ง `--overwrite`
จึงควรนำเข้าเฉพาะวันก่อนวันแรกที่ Easy CMS เริ่มนับ ยอดจะได้ไม่ซ้อนกัน วันที่นำเข้าไม่มีเวลาการอ่านและข้อมูลผู้อ่าน
เวลาการอ่านเฉลี่ยในหน้า Views จึงคิดจากวันที่มีข้อมูลเท่านั้น

ยอดจากเครื่องมืออื่นนับไม่เหมือนกัน ตัวบล็อก script มักบล็อกเครื่องมือภายนอก และบางเครื่องมือนับผู้ใช้ admin กับการ reload ด้วย
ยอดที่นำเข้าจะรวมกับยอดที่ Easy CMS นับเป็นตัวเลขเดียว

## Content Security Policy {#csp}

ถ้าเว็บส่ง Content Security Policy ให้อนุญาต Tag Manager และทุกอย่างที่แท็กของคุณโหลด:

```
script-src 'self' https://www.googletagmanager.com;
```

## ขั้นต่อไป {#next-steps}

- [SEO](./seo): meta tag, sitemap และ structured data ของหน้าเดียวกัน
- [ฟอร์ม](./forms): ฟอร์มในหน้า admin พร้อมกันสแปม

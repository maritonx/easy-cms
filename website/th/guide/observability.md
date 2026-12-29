# Observability {#observability}

::: info หน้านี้สอนอะไร
ส่ง trace และ metric จาก Easy CMS ด้วย OpenTelemetry: บันทึกอะไรบ้าง ตั้งค่า SDK ใน Next.js,
Nuxt และ `easy-cms serve` อย่างไร และ collector สำหรับลองในเครื่อง

**ควรอ่านก่อน:** [Migration และการ deploy](./deployment) (log และ health check)
:::

[log แบบ JSON](./deployment#logs) บอกว่าแต่ละ request เกิดอะไรขึ้น trace บอกว่าเวลาหมดไปที่ไหน
ส่วน metric บอกว่าเปลี่ยนไปอย่างไรตลอดหลายชั่วโมง Easy CMS ส่งทั้งสองอย่างผ่าน
[OpenTelemetry](https://opentelemetry.io) จึงไปที่เครื่องมือที่ทีมใช้อยู่ได้ เช่น Jaeger,
Grafana Tempo กับ Prometheus, Datadog, Honeycomb, New Relic หรือ AWS X-Ray

```ts
export default defineConfig({
  telemetry: true,
  // ...
})
```

Easy CMS ใช้แค่ `@opentelemetry/api` ให้ติดตั้ง package นี้และตั้งค่า SDK ของ OpenTelemetry
ในแอป (ดูด้านล่าง) SDK เป็นตัวตัดสินว่าข้อมูลไปที่ไหน ถ้าไม่ตั้ง `telemetry` Easy CMS
จะไม่โหลด `@opentelemetry/api` และไม่ทำงานเพิ่มเลย ส่วน `telemetry: { traces: false }` หรือ
`{ metrics: false }` ปิดอย่างใดอย่างหนึ่ง

## Trace {#traces}

ทุก API request มี span และข้างในมี span ของการเรียก Local API และการเรียกฐานข้อมูลแต่ละครั้ง

```text
easy-cms GET /api/cms/:collection        42 ms   (server)
└─ easy-cms find posts                   40 ms
   ├─ db find posts                      31 ms   (client)
   └─ db findByIds categories             6 ms   (client)
```

- **request:** `easy-cms <METHOD> <route>` โดย route เป็นแบบ template (`/api/cms/:collection/:id`)
  มี `http.request.method`, `http.route` และ `http.response.status_code` ถ้าเป็น
  [endpoint](./plugins#endpoints) route คือ `path` ของมัน (`/u/:name`) ส่วน request ที่ไม่ตรงกับ
  route ไหนเลย (404) จะเป็น `other` ถ้า framework trace request อยู่แล้ว (Next.js ทำ) span
  จะอยู่ใน span ของ framework ส่วน `easy-cms serve` จะเป็น server span เอง health check
  ไม่ถูก trace
- **Local API:** `easy-cms find posts`, `easy-cms update posts`, `easy-cms findGlobal site`…
  รวมถึงตอนโค้ดของคุณเองเรียก Local API ภายใน request ที่ถูก trace
- **ฐานข้อมูล:** `db <call> <collection>` มี `db.system.name` (`postgresql`, `sqlite`),
  `db.operation.name` และ `db.collection.name` Easy CMS ไม่ trace SQL ทีละคำสั่ง ถ้าต้องการ
  ใช้ instrumentation ของ `pg` หรือ libSQL ได้
- **งานเบื้องหลัง:** `easy-cms jobs.run` ทุกครั้งที่งานรัน ข้างในมี `easy-cms job <name>` สำหรับ
  [jobs](./jobs) ของคุณ รายการใน [outbox](./hooks#outbox) คือ
  `easy-cms outbox <event> <collection>` ที่รันทันทีหลัง save จะอยู่ใต้ `easy-cms outbox.run`
  ซึ่งเริ่ม trace ของตัวเอง และมี link กลับไปที่ span ของการ save เพราะ outbox ยังทำงานต่อหลังส่ง
  response ไปแล้ว ส่วนที่ retry จะอยู่ใต้ `easy-cms jobs.run`

attribute ของ Easy CMS เอง:

| Attribute | อยู่ที่ |
|---|---|
| `easy_cms.operation` | การเรียก Local API: `find`, `create`, `updateGlobal`… |
| `easy_cms.collection` | การเรียก Local API และรายการใน outbox: slug ของ collection หรือ global |
| `easy_cms.job` | `easy-cms job <name>`: ชื่อของ job |
| `easy_cms.event` | รายการใน outbox: `create`, `update`, `draft` หรือ `delete` |

span มีแค่ชื่อ ไม่มีค่า: collection, route, operation, status code และชนิดของ error
(`error.type` เช่น `VALIDATION_ERROR`) ไม่มีค่าใน `where`, เอกสาร, query string, อีเมล
หรือ user id

ถ้าใช้ log แบบ JSON ทุกบรรทัดที่ log ภายใน span จะมี `traceId` และ `spanId` คู่กับ
`requestId` จาก log บรรทัดหนึ่งจึงเปิด trace ของมันได้เลย

### เวลาที่ไม่มี span {#time-without-a-span}

กฎการเข้าถึง (access), [hook](./hooks) และการตรวจข้อมูล (validation) ไม่มี span ของตัวเอง
เวลาของมันจะเห็นเป็นช่องว่าง คือช่วงใน `easy-cms create posts` ที่ไม่มี span ข้างในอันไหนครอบอยู่
ช่องว่างหลัง `db create posts` มักเป็น hook `afterChange` เช่น hook ที่รอ service อื่นตอบ

ถ้าอยากให้เวลาช่วงนั้นมีชื่อ ให้สร้าง span ใน hook แล้ว span จะไปอยู่ใน span ของ Easy CMS

```ts
import { trace } from '@opentelemetry/api'

const tracer = trace.getTracer('my-site')

// ใน collection:
hooks: {
  afterChange: [
    ({ doc }) =>
      tracer.startActiveSpan('index post', async (span) => {
        try {
          await fetch('https://search.example.com/index', {
            method: 'POST',
            body: JSON.stringify({ id: doc.id }),
          })
        } finally {
          span.end()
        }
      }),
  ],
}
```

ถ้าส่วนที่ช้าเป็น after hook ใช้ [outbox](./hooks#outbox) ย้ายออกจาก request ได้

### Trace ที่ไม่ได้มาจาก request {#traces-without-a-request}

มี trace สองแบบที่เริ่มนอก request ใด ๆ แม้ service จะเงียบอยู่ก็จะเห็น

- **ทุกครั้งที่เริ่ม:** การใช้ `auth.password` อ่านการตั้งค่าการเข้าสู่ระบบที่บันทึกไว้ใน admin และ policy
  ที่บันทึกไว้ครั้งก่อน เป็น `db find admin-settings` และ `db findGlobal easy-cms:password-policy`
  แต่ละอันเป็น trace ของตัวเองที่ไม่มี parent ถ้า policy เปลี่ยนจะมีการเรียกที่ปิด session เก่าเพิ่มมา
  บน production ถ้ายังไม่มีผู้ดูแลระบบคนแรกและไม่ได้ตั้ง setup code จะมี `db count users` ด้วย
  ทุก instance และทุก cold start ส่งชุดนี้
- **ทุกนาที:** เซิร์ฟเวอร์ที่รันค้างไว้จะรัน [jobs](./jobs) ทุก 60 วินาที เว็บที่ไม่มีใครใช้จึงยังส่ง trace
  `easy-cms jobs.run` ราวนาทีละครั้ง ข้างในมี span `db` อีกไม่กี่อัน (backup, การตั้งค่า, bulk operation)
  แม้ไม่มีงานให้ทำ ถ้าใช้ cron เรียก `<api>/jobs/run` จะได้หนึ่ง trace ต่อการเรียกแทน

ถ้าไม่อยากเห็น ให้ตัดทิ้งใน sampler ของ SDK ตามชื่อ span โดย root sampler ของ `ParentBasedSampler`
เห็นเฉพาะ span ที่ไม่มี parent ส่วน span ข้างในจะตามการตัดสินของ root

```js
// otel.mjs ต้อง npm install @opentelemetry/sdk-trace-base
import { SamplingDecision } from '@opentelemetry/api'
import { NodeSDK } from '@opentelemetry/sdk-node'
import { ParentBasedSampler, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base'

const jobs = new TraceIdRatioBasedSampler(0.05) // เก็บการรันงาน 1 ใน 20 ครั้ง
const sampler = new ParentBasedSampler({
  root: {
    shouldSample(context, traceId, name) {
      if (name === 'easy-cms jobs.run') return jobs.shouldSample(context, traceId)
      // การเรียกฐานข้อมูลที่ไม่มี parent: การอ่านตอนเริ่ม
      if (name.startsWith('db ')) return { decision: SamplingDecision.NOT_RECORD }
      return { decision: SamplingDecision.RECORD_AND_SAMPLED }
    },
    toString: () => 'EasyCmsSampler',
  },
})

const sdk = new NodeSDK({ sampler /* , traceExporter, metricReaders… */ })
```

`easy-cms jobs.run` ที่ถูกตัดจะพา span `easy-cms job <name>` ของ jobs คุณหายไปด้วย แต่ metric
`easy_cms.jobs.*` ยังนับทุกการรัน หรือจะกรองตามชื่อที่ collector แทนก็ได้ (processor `filter`)

## Metric {#metrics}

| Metric | ชนิด | Attribute |
|---|---|---|
| `http.server.request.duration` | histogram, วินาที | `http.request.method`, `http.route`, `http.response.status_code` |
| `db.client.operation.duration` | histogram, วินาที | `db.system.name`, `db.operation.name`, `db.collection.name` |
| `easy_cms.jobs.runs` | counter | `job`, `result` (`ok`, `failed`) |
| `easy_cms.jobs.duration` | histogram, วินาที | `job` |
| `easy_cms.queue.size` | gauge | `queue` (`outbox`, `webhooks`, `emails`, `scheduled`), `state` (`pending`, `failed`) |
| `easy_cms.scheduled.late` | gauge | การ publish ตามเวลาที่สายเกิน 10 นาที |

gauge ของคิวนับตอนงานรัน (ทุกนาที หรือเมื่อ cron เรียก) ไม่ใช่ตอนอ่าน dashboard ที่ refresh
บ่อยจึงไม่เพิ่ม query alert ที่ควรตั้งก่อน: `easy_cms.scheduled.late` มากกว่า 0
(ไม่มีอะไรรันงาน) และ `easy_cms.queue.size` ที่ `state="failed"` เพิ่มขึ้นเรื่อยๆ

## ตั้งค่า SDK {#setting-up-the-sdk}

### Next.js {#next-js}

Next.js โหลด `instrumentation.ts` ก่อนแอป ใช้ `@vercel/otel` ได้แบบนี้

```sh
npm install @opentelemetry/api @vercel/otel
```

```ts
// instrumentation.ts
import { registerOTel } from '@vercel/otel'

export function register() {
  registerOTel({ serviceName: 'my-site' })
}
```

Next.js สร้าง span ให้ทุก request อยู่แล้ว span ของ Easy CMS จึงอยู่ข้างใน

### Nuxt และ `easy-cms serve` {#nuxt-and-easy-cms-serve}

โหลด Node SDK ก่อนเซิร์ฟเวอร์เริ่มด้วย `--import` ไฟล์อยู่ใน
[examples/otel](https://github.com/maritonx/easy-cms/tree/main/examples/otel) ของ repo

```sh
npm install @opentelemetry/api @opentelemetry/sdk-node @opentelemetry/sdk-metrics \
  @opentelemetry/exporter-trace-otlp-http @opentelemetry/exporter-metrics-otlp-http
```

```sh
node --import ./otel.mjs .output/server/index.mjs        # Nuxt
node --import ./otel.mjs node_modules/easy-cms/bin/easy-cms.js serve
```

`OTEL_EXPORTER_OTLP_ENDPOINT` บอกว่าส่งไปที่ไหน (ค่าเริ่มต้น `http://localhost:4318`) และ
`OTEL_SERVICE_NAME` ตั้งชื่อ service ให้แอปมี `@opentelemetry/api` ชุดเดียว เพราะสองชุดที่
minor version ต่างกันอาจมองไม่เห็น SDK ของกันและกัน

### ส่งออกไปจริงไหม {#is-anything-sent}

ถ้าไม่มี SDK `@opentelemetry/api` จะให้แต่ตัวที่ไม่ทำอะไร (no-op) ตั้ง `telemetry: true` อย่างเดียวจึงไม่ส่งอะไรเลย
การ์ด **ระบบ** บน dashboard ของ admin บอกว่าเป็นแบบไหน

| Trace และ metric | ความหมาย |
|---|---|
| ส่งผ่าน OpenTelemetry | มี SDK รับทุกอย่างที่ `telemetry` เปิดไว้ |
| เปิดอยู่ แต่ไม่มี OpenTelemetry SDK ที่ลงทะเบียนไว้ | ไม่มีอะไรถูกส่งออกไป ให้ตั้งค่า SDK ตามด้านบน |
| ส่งผ่าน OpenTelemetry แต่ไม่มี SDK รับ metric (หรือ trace) | SDK มี tracer provider แต่ไม่มี meter provider (หรือกลับกัน) ให้ใส่ `metricReaders` (หรือ `traceExporter`) |

trace ถูกตรวจทุกครั้งที่เปิด dashboard SDK ที่เริ่มหลัง Easy CMS จึงนับด้วย แต่ metric ไม่ใช่
`@opentelemetry/api` ให้ meter แบบ no-op กับใครก็ตามที่ขอก่อน SDK ลงทะเบียน และจะเป็น no-op ไปตลอด
ให้เริ่ม SDK ก่อน Easy CMS (`--import` หรือ `instrumentation.ts`) ตามด้านบน

การ์ดนี้รู้แค่ว่ามี SDK ไม่รู้ว่า collector ได้รับข้อมูลหรือไม่ ถ้า collector ล่ม request จะไม่รอ
และโดยค่าเริ่มต้น Node SDK จะทิ้ง span โดยไม่มีสักบรรทัดใน log ให้ตั้ง `OTEL_LOG_LEVEL=warn` เพื่อให้เห็น

```sh
OTEL_LOG_LEVEL=warn node --import ./otel.mjs node_modules/easy-cms/bin/easy-cms.js serve
```

จากนั้นการส่งที่ล้มเหลว (`ECONNREFUSED`) และ span ที่ถูกทิ้ง
(`Dropped 120 spans because maxQueueSize reached`) จะขึ้นใน log เป็นรูปแบบของ SDK เอง
ไม่ใช่ JSON ของ Easy CMS

## ลองในเครื่อง {#try-it-locally}

[examples/otel](https://github.com/maritonx/easy-cms/tree/main/examples/otel) รัน OpenTelemetry
Collector ที่ส่ง trace ไป Jaeger และ metric ไป Prometheus

```sh
cd examples/otel
docker compose up -d
```

เปิดแอปที่ตั้ง `telemetry: true` พร้อม SDK แล้วเปิดสักสองสามหน้า จากนั้นดู trace ที่
`http://localhost:16686` และ query `http_server_request_duration_seconds_count` ที่
`http://localhost:9090`

# Observability

::: info What you'll learn
Send traces and metrics from Easy CMS with OpenTelemetry: what it records, how to set up the SDK
in Next.js, Nuxt and `easy-cms serve`, and a local collector to try it.

**Before this page:** [Migrations & deployment](./deployment) (logs and health checks).
:::

[JSON logs](./deployment#logs) say what happened in each request. Traces say where its time went;
metrics say how that changes over hours. Easy CMS sends both through
[OpenTelemetry](https://opentelemetry.io), so they go to whatever your team uses: Jaeger, Grafana
Tempo and Prometheus, Datadog, Honeycomb, New Relic, AWS X-Ray.

```ts
export default defineConfig({
  telemetry: true,
  // ...
})
```

Easy CMS uses only `@opentelemetry/api`. Install it, and set up the OpenTelemetry SDK in your app
(below): the SDK decides where data goes. Without `telemetry`, Easy CMS doesn't load
`@opentelemetry/api` and does no extra work. `telemetry: { traces: false }` or
`{ metrics: false }` turns one of them off.

## Traces

Each API request gets a span, with a span for each Local API call and each database call inside:

```text
easy-cms GET /api/cms/:collection        42 ms   (server)
└─ easy-cms find posts                   40 ms
   ├─ db find posts                      31 ms   (client)
   └─ db findByIds categories             6 ms   (client)
```

- **Requests:** `easy-cms <METHOD> <route>`, with the route as a template (`/api/cms/:collection/:id`),
  `http.request.method`, `http.route` and `http.response.status_code`. For an
  [endpoint](./plugins#endpoints) the route is its `path` (`/u/:name`); a request that no route
  has (a 404) is `other`. When a framework already traces the request (Next.js does), the span sits
  inside its span; with `easy-cms serve` it is the server span itself. Health checks aren't traced.
- **Local API:** `easy-cms find posts`, `easy-cms update posts`, `easy-cms findGlobal site`… also
  when your own code calls the Local API inside a traced request.
- **Database:** `db <call> <collection>`, with `db.system.name` (`postgresql`, `sqlite`),
  `db.operation.name` and `db.collection.name`. Easy CMS doesn't trace each SQL statement; the
  instrumentation for `pg` or libSQL can, if you need that.
- **Background work:** `easy-cms jobs.run` for each run of the jobs, with `easy-cms job <name>` for
  your [jobs](./jobs) inside. An [outbox](./hooks#outbox) entry is
  `easy-cms outbox <event> <collection>`. Right after a save it sits under `easy-cms outbox.run`,
  which starts a trace of its own with a link to the save's span: the outbox goes on after the
  response is sent. Retries sit under `easy-cms jobs.run`.

Easy CMS's own attributes:

| Attribute | On |
|---|---|
| `easy_cms.operation` | Local API calls: `find`, `create`, `updateGlobal`… |
| `easy_cms.collection` | Local API calls and outbox entries: the collection's or the global's slug |
| `easy_cms.job` | `easy-cms job <name>`: the job's name |
| `easy_cms.event` | Outbox entries: `create`, `update`, `draft` or `delete` |

Spans carry names, not values: collections, routes, operations, status codes and the kind of an
error (`error.type`, e.g. `VALIDATION_ERROR`). Never the values of a `where`, documents, query
strings, emails or user ids.

With JSON logs, each line logged inside a span has its `traceId` and `spanId`, next to the
`requestId`: from a log line you can open its trace.

### Time without a span

Access rules, [hooks](./hooks) and validation have no spans of their own. Their time shows as a
gap: part of `easy-cms create posts` that none of the spans inside it covers. A gap after
`db create posts` is usually an `afterChange` hook, such as one that waits for another service.

To give that time a name, make a span in the hook. It goes inside Easy CMS's span:

```ts
import { trace } from '@opentelemetry/api'

const tracer = trace.getTracer('my-site')

// In the collection:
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

If the slow part is an after hook, the [outbox](./hooks#outbox) takes it out of the request.

### Traces without a request

Two kinds of trace start outside any request, so expect them in an otherwise quiet service:

- **At each start:** applying `auth.password` reads the sign-in settings saved in the admin and
  the policy recorded last time: `db find admin-settings` and
  `db findGlobal easy-cms:password-policy`, each a trace of its own with no parent. A changed
  policy adds the calls that end old sessions; in production, before the first admin exists and
  without a setup code, `db count users` too. Each instance and each cold start sends them.
- **Every minute:** a long-running server runs the [jobs](./jobs) every 60 seconds, so an idle
  site still sends an `easy-cms jobs.run` trace about once a minute, with a few `db` spans inside
  (backups, settings, bulk operations) even when there is nothing to do. A cron calling
  `<api>/jobs/run` sends one per call instead.

To keep them out, drop them in the SDK's sampler by span name. The root sampler of a
`ParentBasedSampler` sees only spans without a parent, so the spans inside go with their root:

```js
// otel.mjs, with npm install @opentelemetry/sdk-trace-base
import { SamplingDecision } from '@opentelemetry/api'
import { NodeSDK } from '@opentelemetry/sdk-node'
import { ParentBasedSampler, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base'

const jobs = new TraceIdRatioBasedSampler(0.05) // 1 run of the jobs in 20
const sampler = new ParentBasedSampler({
  root: {
    shouldSample(context, traceId, name) {
      if (name === 'easy-cms jobs.run') return jobs.shouldSample(context, traceId)
      // Database calls with no parent: the reads at each start.
      if (name.startsWith('db ')) return { decision: SamplingDecision.NOT_RECORD }
      return { decision: SamplingDecision.RECORD_AND_SAMPLED }
    },
    toString: () => 'EasyCmsSampler',
  },
})

const sdk = new NodeSDK({ sampler /* , traceExporter, metricReaders… */ })
```

A dropped `easy-cms jobs.run` takes your jobs' `easy-cms job <name>` spans with it; the
`easy_cms.jobs.*` metrics still count every run. A collector can filter by name instead
(the `filter` processor).

## Metrics

| Metric | Type | Attributes |
|---|---|---|
| `http.server.request.duration` | histogram, seconds | `http.request.method`, `http.route`, `http.response.status_code` |
| `db.client.operation.duration` | histogram, seconds | `db.system.name`, `db.operation.name`, `db.collection.name` |
| `easy_cms.jobs.runs` | counter | `job`, `result` (`ok`, `failed`) |
| `easy_cms.jobs.duration` | histogram, seconds | `job` |
| `easy_cms.queue.size` | gauge | `queue` (`outbox`, `webhooks`, `emails`, `scheduled`), `state` (`pending`, `failed`) |
| `easy_cms.scheduled.late` | gauge | Scheduled publishes more than 10 minutes late |

The queue gauges are counted when jobs run (every minute, or when your cron calls them), not when
they are read, so a dashboard that refreshes often doesn't add queries. Good alerts to start with:
`easy_cms.scheduled.late` above 0 (nothing runs the jobs), and `easy_cms.queue.size` with
`state="failed"` growing.

## Setting up the SDK

### Next.js

Next.js loads `instrumentation.ts` before the app. With `@vercel/otel`:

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

Next.js already makes a span for each request, so Easy CMS's spans appear inside it.

### Nuxt and `easy-cms serve`

Load the Node SDK before the server starts, with `--import`. The repo's
[examples/otel](https://github.com/maritonx/easy-cms/tree/main/examples/otel) has the file:

```sh
npm install @opentelemetry/api @opentelemetry/sdk-node @opentelemetry/sdk-metrics \
  @opentelemetry/exporter-trace-otlp-http @opentelemetry/exporter-metrics-otlp-http
```

```sh
node --import ./otel.mjs .output/server/index.mjs        # Nuxt
node --import ./otel.mjs node_modules/easy-cms/bin/easy-cms.js serve
```

`OTEL_EXPORTER_OTLP_ENDPOINT` says where to send (default `http://localhost:4318`), and
`OTEL_SERVICE_NAME` names the service. Keep one `@opentelemetry/api` in the app: two copies of
different minor versions may not see each other's SDK.

### Is anything sent?

Without an SDK, `@opentelemetry/api` hands out no-ops: `telemetry: true` alone sends nothing. The
**System** card on the admin's dashboard says which it is:

| Telemetry | Means |
|---|---|
| OpenTelemetry | An SDK takes all that `telemetry` turns on. |
| On, but no OpenTelemetry SDK is registered | Nothing is sent. Set up the SDK as above. |
| OpenTelemetry, but no SDK takes metrics (or traces) | The SDK has a tracer provider but no meter provider (or the other way round): pass `metricReaders` (or a `traceExporter`). |

Traces are checked each time the dashboard loads, so an SDK started after Easy CMS counts. Metrics
aren't: `@opentelemetry/api` gives no-op meters to anything that asks before an SDK registers, and
they stay no-ops. Start the SDK before Easy CMS (`--import`, `instrumentation.ts`), as above.

The card knows that an SDK is there, not that the collector gets anything. When the collector is
down, requests don't wait for it, and by default the Node SDK drops the spans without a line in the
log. Set `OTEL_LOG_LEVEL=warn` to see it:

```sh
OTEL_LOG_LEVEL=warn node --import ./otel.mjs node_modules/easy-cms/bin/easy-cms.js serve
```

Failed exports (`ECONNREFUSED`) and dropped spans
(`Dropped 120 spans because maxQueueSize reached`) are then logged, in the SDK's own format rather than Easy CMS's JSON.

## Try it locally

[examples/otel](https://github.com/maritonx/easy-cms/tree/main/examples/otel) runs an OpenTelemetry
Collector that sends traces to Jaeger and metrics to Prometheus:

```sh
cd examples/otel
docker compose up -d
```

Start your app with `telemetry: true` and the SDK, open a few pages, then look at the traces at
`http://localhost:16686` and query `http_server_request_duration_seconds_count` at
`http://localhost:9090`.

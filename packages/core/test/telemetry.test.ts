import { createNoopMeter, metrics, type Tracer, trace } from '@opentelemetry/api'
import { afterEach, describe, expect, it } from 'vitest'
import { routeOf, Telemetry } from '../src/telemetry.js'

// Routes in spans and metrics (#179): the built-in routes as templates, never values from a path.

const slugs = { collections: [{ slug: 'posts' }, { slug: 'users' }], globals: [{ slug: 'site' }] }
const route = (path: string) => routeOf(path.split('/').filter(Boolean), slugs)

describe('routeOf', () => {
  it('names built-in routes by their templates', () => {
    expect(route('/posts')).toBe('/:collection')
    expect(route('/posts/1')).toBe('/:collection/:id')
    expect(route('/posts/1/versions/7/restore')).toBe('/:collection/:id/versions/:id/restore')
    expect(route('/posts/bulk/3/cancel')).toBe('/:collection/bulk/:id/cancel')
    expect(route('/posts/export.csv')).toBe('/:collection/export.csv')
    expect(route('/globals/site')).toBe('/globals/:global')
    expect(route('/auth/login')).toBe('/auth/login')
    expect(route('/users/login')).toBe('/users/login')
    expect(route('/auth/github/callback')).toBe('/auth/:provider/callback')
    expect(route('/admin/ui/views/posts/default')).toBe('/admin/ui/views/:collection/default')
    expect(route('/admin/jobs/tasks/9/retry')).toBe('/admin/jobs/tasks/:id/retry')
    expect(route('/media/file/photo.jpg')).toBe('/media/file/:name')
  })

  it('keeps words from the path out: ids that look like slugs are ids', () => {
    expect(route('/posts/somchai')).toBe('/:collection/:id')
    expect(route('/users/somchai@example.test')).toBe('/:collection/:id')
    expect(route('/posts/1/somchai')).toBeUndefined()
  })

  it('has no route for what matches none (a 404)', () => {
    expect(route('/opening-hours')).toBeUndefined()
    expect(route('/opening-hours/somchai')).toBeUndefined()
    expect(route('/globals/somchai')).toBeUndefined()
    expect(route('/admin/somchai')).toBeUndefined()
    // Internal collections aren't served.
    expect(route('/sessions/1')).toBeUndefined()
    expect(route('')).toBeUndefined()
  })
})

// Without an SDK, @opentelemetry/api hands out no-ops: the dashboard says so (Telemetry.sdk).
describe('whether an OpenTelemetry SDK takes the telemetry', () => {
  afterEach(() => {
    trace.disable()
    metrics.disable()
  })
  // Stand-ins for an SDK's providers: anything registered but the API's no-ops. No span is
  // started here, so the tracer is never used.
  const tracerProvider = { getTracer: () => ({}) as Tracer }
  const meterProvider = { getMeter: () => Object.create(createNoopMeter()) }

  it('says no for each signal while no SDK is registered', async () => {
    const telemetry = await Telemetry.load(true)
    expect(telemetry?.sdk()).toEqual({ traces: false, metrics: false })
    const tracesOnly = await Telemetry.load({ metrics: false })
    expect(tracesOnly?.sdk()).toEqual({ traces: false })
  })

  it('says yes once an SDK is registered, before or after the CMS starts', async () => {
    metrics.setGlobalMeterProvider(meterProvider)
    const telemetry = await Telemetry.load(true)
    expect(telemetry?.sdk()).toEqual({ traces: false, metrics: true })
    // Tracers handed out earlier follow the SDK, so it is checked as the status is read.
    trace.setGlobalTracerProvider(tracerProvider)
    expect(telemetry?.sdk()).toEqual({ traces: true, metrics: true })
  })

  it('says no for metrics when the SDK came after the CMS: its meter stays a no-op', async () => {
    const telemetry = await Telemetry.load(true)
    metrics.setGlobalMeterProvider(meterProvider)
    trace.setGlobalTracerProvider(tracerProvider)
    expect(telemetry?.sdk()).toEqual({ traces: true, metrics: false })
  })
})

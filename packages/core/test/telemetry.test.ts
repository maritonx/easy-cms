import { describe, expect, it } from 'vitest'
import { routeOf } from '../src/telemetry.js'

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

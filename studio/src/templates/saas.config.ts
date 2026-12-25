import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'
import { multiTenantPlugin } from '@easy-cms/plugin-multi-tenant'

// A multi-tenant SaaS: each customer (a tenant) sees only its own projects and tasks. Switch
// tenants at the top of the admin's menu; tenants are under Settings. The dashboard counts the
// tenant chosen.
export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  // Plugins' hooks run in the request, as in 1.x; 2.0 turns the outbox on by default.
  outbox: false,
  auth: { rbac: true },
  admin: {
    brand: { name: 'Taskflow', color: '#0f766e' },
    nav: [{ id: 'work', label: { en: 'Work', th: 'งาน' }, icon: 'layout-grid', order: 0 }],
    dashboard: [
      {
        type: 'stat',
        label: { en: 'Active projects', th: 'โปรเจกต์ที่ทำอยู่' },
        collection: 'projects',
        where: { status: { equals: 'active' } },
      },
      {
        type: 'stat',
        label: { en: 'Open tasks', th: 'งานที่ค้าง' },
        collection: 'tasks',
        where: { done: { not_equals: true } },
      },
      {
        type: 'stat',
        label: { en: 'High priority open', th: 'งานด่วนที่ค้าง' },
        collection: 'tasks',
        where: { done: { not_equals: true }, priority: { equals: 'high' } },
      },
      {
        type: 'list',
        label: { en: 'Due soon', th: 'ใกล้กำหนด' },
        collection: 'projects',
        where: { dueDate: { gte: '$today' } },
        sort: 'dueDate',
        fields: ['dueDate', 'status'],
      },
      'collections',
    ],
  },
  collections: [
    {
      slug: 'projects',
      useAsTitle: 'name',
      admin: { group: 'work', icon: 'folder' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'status', type: 'select', options: ['active', 'paused', 'done'] },
        { name: 'dueDate', type: 'date' },
      ],
    },
    {
      slug: 'tasks',
      useAsTitle: 'title',
      admin: { group: 'work', icon: 'layers' },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'project', type: 'relationship', to: 'projects', required: true },
        { name: 'done', type: 'boolean' },
        { name: 'priority', type: 'select', options: ['low', 'medium', 'high'] },
      ],
    },
  ],
  plugins: [multiTenantPlugin({ collections: ['projects', 'tasks'] })],
})

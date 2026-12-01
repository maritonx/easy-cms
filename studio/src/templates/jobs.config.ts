import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

// A job board: companies post positions; candidates apply. Positions are public once
// published; applications are for signed-in staff only. Recruiters start on the applications.
export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  auth: { roles: ['admin', 'recruiter'] },
  admin: {
    brand: { name: 'Hire Board', color: '#0e7490' },
    nav: [
      { id: 'hiring', label: { en: 'Hiring', th: 'รับสมัคร' }, icon: 'briefcase', order: 0 },
      { id: 'employers', label: { en: 'Companies', th: 'บริษัท' }, icon: 'building', order: 1 },
    ],
    dashboard: [
      {
        type: 'stat',
        label: { en: 'New applications', th: 'ใบสมัครใหม่' },
        collection: 'applications',
        where: { stage: { equals: 'new' } },
      },
      {
        type: 'stat',
        label: { en: 'In interview', th: 'นัดสัมภาษณ์' },
        collection: 'applications',
        where: { stage: { equals: 'interview' } },
      },
      {
        type: 'stat',
        label: { en: 'Open positions', th: 'ตำแหน่งที่เปิด' },
        collection: 'positions',
        where: { status: { equals: 'published' } },
      },
      {
        type: 'list',
        label: { en: 'Latest applications', th: 'ใบสมัครล่าสุด' },
        collection: 'applications',
        sort: '-createdAt',
        fields: ['position', 'stage'],
      },
      { panel: 'drafts', roles: ['admin'] },
      'collections',
    ],
    home: ({ user }) =>
      user.role === 'recruiter' ? '/collections/applications?board=1' : undefined,
  },
  collections: [
    {
      slug: 'companies',
      useAsTitle: 'name',
      access: { read: () => true },
      admin: { group: 'employers', icon: 'building' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'location', type: 'text' },
      ],
    },
    {
      slug: 'positions',
      useAsTitle: 'title',
      drafts: true,
      admin: { group: 'hiring', icon: 'briefcase' },
      access: { read: ({ user }) => (user ? true : { status: { equals: 'published' } }) },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'slug', type: 'slug', from: 'title', unique: true },
        { name: 'company', type: 'relationship', to: 'companies', required: true },
        { name: 'type', type: 'select', options: ['full-time', 'part-time', 'contract'] },
        { name: 'remote', type: 'boolean' },
        { name: 'salaryFrom', type: 'number', min: 0 },
        { name: 'description', type: 'richText' },
      ],
    },
    {
      slug: 'applications',
      useAsTitle: 'name',
      access: { create: () => true, read: ({ user }) => !!user },
      admin: {
        group: 'hiring',
        icon: 'file-text',
        board: { groupBy: 'stage', fields: ['position', 'email'] },
      },
      fields: [
        { name: 'position', type: 'relationship', to: 'positions', required: true },
        { name: 'name', type: 'text', required: true },
        { name: 'email', type: 'email', required: true },
        { name: 'coverLetter', type: 'textarea' },
        {
          name: 'stage',
          type: 'select',
          options: ['new', 'interview', 'offer', 'rejected'],
          defaultValue: 'new',
        },
      ],
    },
    { slug: 'media', admin: { group: 'settings' }, fields: [] },
  ],
})

import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

// Online courses: courses made of lessons, instructors, and students enrolled in courses.
export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  admin: {
    brand: { name: 'Learn TypeScript', color: '#6d28d9' },
    nav: [
      { id: 'teaching', label: { en: 'Teaching', th: 'การสอน' }, icon: 'graduation-cap', order: 0 },
      { id: 'learners', label: { en: 'Students', th: 'นักเรียน' }, icon: 'users', order: 1 },
    ],
    dashboard: [
      { type: 'stat', label: { en: 'Students', th: 'นักเรียน' }, collection: 'students' },
      {
        type: 'stat',
        label: { en: 'Published courses', th: 'คอร์สที่เปิด' },
        collection: 'courses',
        where: { status: { equals: 'published' } },
      },
      { type: 'stat', label: { en: 'Lessons', th: 'บทเรียน' }, collection: 'lessons' },
      {
        type: 'list',
        label: { en: 'Newest students', th: 'นักเรียนล่าสุด' },
        collection: 'students',
        sort: '-createdAt',
        fields: ['courses'],
      },
      'drafts',
      'collections',
    ],
  },
  collections: [
    {
      slug: 'instructors',
      useAsTitle: 'name',
      access: { read: () => true },
      admin: { group: 'teaching', icon: 'user', order: 2 },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'bio', type: 'textarea' },
      ],
    },
    {
      slug: 'courses',
      useAsTitle: 'title',
      drafts: true,
      access: { read: () => true },
      admin: { group: 'teaching', icon: 'graduation-cap', order: 0 },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'slug', type: 'slug', from: 'title', unique: true },
        { name: 'instructor', type: 'relationship', to: 'instructors' },
        { name: 'level', type: 'select', options: ['beginner', 'intermediate', 'advanced'] },
        { name: 'price', type: 'number', min: 0 },
        { name: 'summary', type: 'textarea' },
      ],
    },
    {
      slug: 'lessons',
      useAsTitle: 'title',
      access: { read: ({ user }) => !!user },
      admin: { group: 'teaching', icon: 'book-open', order: 1 },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'course', type: 'relationship', to: 'courses', required: true },
        { name: 'order', type: 'number' },
        { name: 'minutes', type: 'number' },
        { name: 'content', type: 'richText' },
      ],
    },
    {
      slug: 'students',
      useAsTitle: 'name',
      admin: { group: 'learners', icon: 'users' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'email', type: 'email', required: true },
        { name: 'courses', type: 'relationship', to: 'courses', hasMany: true },
      ],
    },
    { slug: 'media', admin: { group: 'settings' }, fields: [] },
  ],
})

import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

// Property listings: homes for sale or rent, the agents who list them, and enquiries from
// visitors. Listings are public; enquiries are for staff, newest on the dashboard.
export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  admin: {
    brand: { name: 'Riverside Homes', color: '#166534' },
    nav: [
      { id: 'listings', label: { en: 'Listings', th: 'ประกาศ' }, icon: 'house', order: 0 },
      { id: 'leads', label: { en: 'Leads', th: 'ผู้สนใจ' }, icon: 'message-square', order: 1 },
    ],
    dashboard: [
      {
        type: 'stat',
        label: { en: 'New enquiries this week', th: 'ผู้สนใจใหม่สัปดาห์นี้' },
        collection: 'enquiries',
        where: { createdAt: { gte: '$startOfWeek' } },
      },
      {
        type: 'stat',
        label: { en: 'For sale', th: 'ขาย' },
        collection: 'listings',
        where: { deal: { equals: 'sale' }, status: { equals: 'published' } },
      },
      {
        type: 'stat',
        label: { en: 'For rent', th: 'เช่า' },
        collection: 'listings',
        where: { deal: { equals: 'rent' }, status: { equals: 'published' } },
      },
      {
        type: 'list',
        label: { en: 'Latest enquiries', th: 'ผู้สนใจล่าสุด' },
        collection: 'enquiries',
        sort: '-createdAt',
        fields: ['listing', 'phone'],
      },
      'drafts',
      'collections',
    ],
  },
  collections: [
    {
      slug: 'agents',
      useAsTitle: 'name',
      access: { read: () => true },
      admin: { group: 'listings', icon: 'user' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'phone', type: 'text' },
        { name: 'email', type: 'email' },
      ],
    },
    {
      slug: 'listings',
      useAsTitle: 'title',
      drafts: true,
      access: { read: () => true },
      admin: { group: 'listings', icon: 'house', order: 0 },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'slug', type: 'slug', from: 'title', unique: true },
        { name: 'deal', type: 'select', required: true, options: ['sale', 'rent'] },
        { name: 'price', type: 'number', required: true, min: 0 },
        { name: 'bedrooms', type: 'number', min: 0 },
        { name: 'area', type: 'number', min: 0 },
        {
          name: 'location',
          type: 'group',
          fields: [
            { name: 'district', type: 'text' },
            { name: 'city', type: 'text' },
          ],
        },
        { name: 'agent', type: 'relationship', to: 'agents' },
        { name: 'description', type: 'richText' },
      ],
    },
    {
      slug: 'enquiries',
      useAsTitle: 'name',
      access: { create: () => true, read: ({ user }) => !!user },
      admin: { group: 'leads', icon: 'message-square' },
      fields: [
        { name: 'listing', type: 'relationship', to: 'listings', required: true },
        { name: 'name', type: 'text', required: true },
        { name: 'phone', type: 'text' },
        { name: 'message', type: 'textarea' },
      ],
    },
    { slug: 'media', admin: { group: 'settings' }, fields: [] },
  ],
})

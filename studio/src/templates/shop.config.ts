import { defineConfig } from '@easy-cms/core'
import { sqlite } from '@easy-cms/db-sqlite'

// An online shop: products in categories, customers, and orders with their lines. Customers
// place orders; staff see and fulfil them, starting on the orders to ship.
export default defineConfig({
  secret: process.env.EASY_CMS_SECRET ?? '',
  db: sqlite({ url: 'file:./cms.db' }),
  auth: { roles: ['admin', 'staff'] },
  admin: {
    brand: { name: 'Doi Chang Coffee', color: '#7c2d12' },
    nav: [
      { id: 'sales', label: { en: 'Sales', th: 'งานขาย' }, icon: 'shopping-cart', order: 0 },
      { id: 'catalog', label: { en: 'Catalog', th: 'สินค้า' }, icon: 'package', order: 1 },
    ],
    dashboard: [
      {
        type: 'stat',
        label: { en: 'To ship', th: 'รอส่ง' },
        collection: 'orders',
        where: { status: { equals: 'paid' } },
      },
      {
        type: 'stat',
        label: { en: 'Awaiting payment', th: 'รอชำระ' },
        collection: 'orders',
        where: { status: { equals: 'pending' } },
      },
      {
        type: 'stat',
        label: { en: 'Sales this month', th: 'ยอดขายเดือนนี้' },
        collection: 'orders',
        sum: 'total',
        where: { status: { in: ['paid', 'shipped'] }, createdAt: { gte: '$startOfMonth' } },
        roles: ['admin'],
      },
      {
        type: 'list',
        label: { en: 'To ship', th: 'รอส่ง' },
        collection: 'orders',
        where: { status: { equals: 'paid' } },
        sort: 'createdAt',
        fields: ['customer', 'total'],
      },
      { panel: 'recent', roles: ['admin'] },
      'collections',
    ],
    // Staff start on what to pack.
    home: ({ user }) =>
      user.role === 'staff' ? '/collections/orders?view=config:to-ship' : undefined,
  },
  collections: [
    {
      slug: 'categories',
      useAsTitle: 'name',
      access: { read: () => true },
      admin: { group: 'catalog', icon: 'tags' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'slug', type: 'slug', from: 'name' },
      ],
    },
    {
      slug: 'products',
      useAsTitle: 'name',
      drafts: true,
      access: { read: () => true },
      admin: { group: 'catalog', icon: 'package' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'slug', type: 'slug', from: 'name', unique: true },
        { name: 'price', type: 'number', required: true, min: 0 },
        { name: 'stock', type: 'number', min: 0 },
        { name: 'category', type: 'relationship', to: 'categories' },
        { name: 'description', type: 'richText' },
      ],
    },
    {
      slug: 'customers',
      useAsTitle: 'name',
      admin: { group: 'sales', icon: 'users' },
      fields: [
        { name: 'name', type: 'text', required: true },
        { name: 'email', type: 'email', required: true, unique: true },
        { name: 'phone', type: 'text' },
      ],
    },
    {
      slug: 'orders',
      useAsTitle: 'number',
      admin: {
        group: 'sales',
        icon: 'shopping-bag',
        board: { groupBy: 'status', fields: ['customer', 'total'] },
        views: [
          {
            id: 'to-ship',
            label: { en: 'To ship', th: 'รอส่ง' },
            where: { status: { equals: 'paid' } },
            sort: 'createdAt',
          },
        ],
      },
      fields: [
        { name: 'number', type: 'text', required: true, unique: true },
        { name: 'customer', type: 'relationship', to: 'customers', required: true },
        {
          name: 'lines',
          type: 'array',
          fields: [
            { name: 'product', type: 'relationship', to: 'products', required: true },
            { name: 'quantity', type: 'number', required: true, min: 1 },
          ],
        },
        { name: 'total', type: 'number' },
        { name: 'status', type: 'select', options: ['pending', 'paid', 'shipped', 'cancelled'] },
      ],
    },
    // The media library: under Settings.
    { slug: 'media', admin: { group: 'settings' }, fields: [] },
  ],
})

---
"@easy-cms/plugin-ecommerce": patch
"@easy-cms/admin": patch
---

The same checkout sent twice no longer makes two orders. Checkout made a new payment each time it was called and nothing claimed the cart, so a double click, a retry or two tabs paying by bank transfer made two orders from one cart, took the stock twice and sent two "Your order" emails. Making an order now claims its cart with one conditional update, the way an order already claims its payment. A second bank transfer payment for a cart that was already ordered is marked failed ("The cart was already ordered") and its checkout answers with the cart's order. A card payment that was actually taken still makes its own order, even when the cart was bought by another payment, so no money is left without an order.

Calendars no longer show "Draft" on documents of collections without drafts. The calendar passed any `status` value to the day list, so a collection with a `status` select of its own (a booking's `confirmed`) showed every document that wasn't `published` as a draft. The status is now kept only for collections with `drafts`.

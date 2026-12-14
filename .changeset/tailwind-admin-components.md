---
"@easy-cms/admin-build": minor
"@easy-cms/admin": minor
"easy-cms": minor
---

Admin components built with `easy-cms build:admin` can use Tailwind CSS v4 (#549).

```css
/* admin/components/acme-stock-badge.css, imported by the component */
@import "tailwindcss";
@import "@easy-cms/admin/tailwind.css";
```

- **Build:** with `tailwindcss` 4 or later and `@tailwindcss/vite` in the project, `build:admin` adds Tailwind's Vite plugin. With Tailwind 3 it warns and builds without it.
- **Theme:** `@easy-cms/admin/tailwind.css` makes the admin's 28 CSS variables Tailwind theme values: colors such as `bg-surface`, `text-muted`, `border-border`, `bg-brand/10`, and `rounded-ecms`, `shadow-ecms-sm`, `font-sans`, `font-mono`. They follow the admin's brand and dark mode. `dark:` matches nothing, since the variables already switch with the theme the user picks.
- **Styles:** a module's elements now share one stylesheet (`adoptedStyleSheets`, or a `<style>` in each where the browser has none). `@property` rules, which don't register inside a shadow root, go once into the page's `<head>` (`<style data-ecms-properties>`); a property another module put there first keeps its rule.

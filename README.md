# SEO pack for s-s-international.com

Prepared 4 December 2026 from a crawl of the live public site.

## What's in this folder

| File | Where it goes | What it does |
|---|---|---|
| `sitemap.xml` | Site root (replace the current one) | 253 URLs: home, 20 category pages, **227 clothing and accessories style pages** (with their main photo for Google Images), 5 catalogue PDFs. The old sitemap had about 21. |
| `sitemap.php` | Site root | Same sitemap, but built live from the image folders, so new styles show up on their own. Optional, see step 5. |
| `robots.txt` | Site root (replace the current one) | Allows everything and points Google to the sitemap. |
| `seo-style-head.php` | Next to `displayImage.php` | Adds a canonical URL, Open Graph extras, Product and Breadcrumb structured data to every style page. |
| `seo-category-head.php` | Next to `products.php` | Gives each of the 20 category pages its own title, meta description, H1 and canonical URL. |
| `home-head-snippet.html` | Paste into the home page `<head>` | Better meta description, canonical, Open Graph, Organization and WebSite structured data. |
| `htaccess-sitemap-snippet.txt` | Optional lines for `.htaccess` | Serves `sitemap.php` at `/sitemap.xml`. |

## Install steps

Take a backup copy of `index.php`, `products.php`, `displayImage.php`, `robots.txt`, `sitemap.xml` and `.htaccess` first.

1. **Upload** `sitemap.xml`, `robots.txt`, `sitemap.php`, `seo-style-head.php` and `seo-category-head.php` to the site root (the folder that holds `index.php`).
2. **Style pages.** Open `displayImage.php`. Inside `<head>`, just after the existing `<title>` and `<meta name="description">`, add one line:
   `<?php include __DIR__ . '/seo-style-head.php'; ?>`
3. **Category pages.** Open `products.php`.
   - Near the top, before any HTML, add: `<?php require __DIR__ . '/seo-category-head.php'; ?>`
   - Replace the `<title>` line with `<title><?= $seo_title ?></title>`
   - Replace the `<meta name="description" ...>` line with `<meta name="description" content="<?= $seo_desc ?>">`
   - Add `<?= $seo_head ?>` on the next line.
   - Change the category heading (currently an H2 like "Bags" or "Products") to `<h1><?= $seo_h1 ?></h1>`.
4. **Home page.** In `index.php` (or `index.html`), replace the current `<meta name="description">` with the contents of `home-head-snippet.html`.
5. **Optional, self-updating sitemap.** Add the two lines from `htaccess-sitemap-snippet.txt` to `.htaccess`, then delete `sitemap.xml` from the server. Open https://s-s-international.com/sitemap.xml and check you see XML listing styles.
6. **Tell Google.** In Google Search Console, go to Sitemaps, submit `sitemap.xml`, then use URL Inspection on one style page and click Request indexing. If Bing Webmaster Tools is set up, submit the same sitemap there.

### Check it worked
- Open a style page, View Source, and look for `rel="canonical"` and `application/ld+json`.
- Paste a style page URL into https://search.google.com/test/rich-results. Breadcrumbs should show as valid.
- Open two category pages and confirm the browser tab titles differ.

## Problems found during the crawl

1. **Leather style pages don't work.** Every leather style link (for example the crocodile print, SLCM and SLVTF codes) opens the generic "Products" listing instead of a style page, even with the site's own link. So they are left out of the sitemap for now. Once `displayImage.php` is fixed for paths under `Leather/` (they contain spaces, such as `Chrome Tanned`), set `INCLUDE_LEATHER` to `true` in `sitemap.php`, and add the leather ranges to the `$ranges` list in `seo-style-head.php`.
2. **Category pages show a random 20.** Each category shows 20 styles picked at random on each visit (men's wallets has 80+). Google may never see some styles from the category pages, which is why the sitemap matters. Showing all styles (or paging them) on category pages would help further.
3. **The same style has several addresses.** Links use `./assets...` with `//` and `+`, while the style page itself links to `assets...` with `%20`. The canonical tag in step 2 tells Google they are one page.
4. **Leather listings are mixed up.** Chrome-tanned flat leather shows vegetable-tanned (SLVTF) codes, and vegetable-tanned milled shows chrome (SLCM) codes. Worth checking the folders.
5. **Category pages had no H1 and identical titles.** Fixed by step 3.

## Notes
- The Product structured data has no price because the site quotes on request. That is valid schema, but Google only shows product rich results (stars, price) when a price or reviews are present. Breadcrumb results will still show.
- The static `sitemap.xml` was built by sampling the random category pages many times. It should be close to complete, but `sitemap.php` reads the folders directly and will catch anything missed.
- Category descriptions are suggestions; edit wording freely, keeping them around 140 to 160 characters.

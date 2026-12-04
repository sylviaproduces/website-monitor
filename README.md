# Website Monitor

Scheduled health checks for your websites, a GTmetrix/Lighthouse-style dashboard, and GitHub issues when something gets worse. It runs on **GitHub Actions** and is hosted on **GitHub Pages**, so there are no servers and no cost for a public repo.

![Dashboard overview](docs/overview.png)

**Each site is checked every Monday, Wednesday and Friday for:**

| Area | What's checked |
|---|---|
| Performance | Lighthouse mobile and desktop on your key pages: Performance, Accessibility, Best Practices and SEO scores, plus Core Web Vitals (LCP, CLS, TBT, FCP, TTFB) and page weight. The top speed opportunities are listed, and the full Lighthouse HTML report is linked. |
| Broken links | Full-site crawl. Internal 404s, broken external links, and broken internal files (PDFs and similar), each with the pages that link to them |
| Images | Images that are missing or fail to load. Images over 300 KB, or far larger than their display size |
| JavaScript | Uncaught exceptions, console errors, and failed script, style, font or API requests on every page |
| Accessibility | axe-core (WCAG 2.2 A/AA) on every crawled page, grouped by rule with impact level |
| SEO | Missing or duplicate titles and descriptions, h1 problems, canonical, `lang`, viewport, accidental `noindex`, robots.txt and sitemap.xml |
| Mobile | Horizontal overflow at 390 px wide, and tap targets smaller than 24×24 px |
| Availability | The homepage responds, HTTP redirects to HTTPS, and the SSL certificate is valid and not close to expiry |
| Screenshots | Mobile and desktop captures of key pages, with a pixel diff against the previous run |

Trends are kept for **90 days**. If anything regresses, the workflow opens **one GitHub issue per site**. If that issue is still open the next time the site regresses, it adds a comment to it.

---

## Setup (about 10 minutes)

1. **Create a public GitHub repo** and push this folder to its `main` branch. See "Why public?" below.
   ```bash
   git init -b main && git add -A && git commit -m "Site checker"
   git remote add origin https://github.com/sylviaproduces/website-monitor.git && git push -u origin main
   ```
2. **Edit `sites.json`** and replace the example sites with your own (configuration is covered below).
3. **Turn on Pages.** Go to repo **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
4. **Run it once.** Open the **Actions** tab, choose **Site checks**, then **Run workflow**.
5. When the run finishes, open `https://sylviaproduces.github.io/website-monitor/`. The link is also on the run's summary page.

After that, it runs every Monday, Wednesday and Friday at 9:17 AM Pacific. To change the time, edit `cron` (and `timezone`) in `.github/workflows/site-checks.yml`. You can also run a single site from **Run workflow** by entering its slug.

### Why public? (free tier)
- **Public repos** get unlimited free Actions minutes and free Pages hosting.
- **Private repos** need a paid plan for Pages. The free 2,000 Actions minutes per month may not cover full crawls of 3–5 sites: each site takes about 10–25 minutes at 300 pages, so roughly 500–1,500 minutes a month at three runs a week.

Since you plan to share the reports, public works well. Everything the checker collects is already public on your sites.

## How it works

```
 cron (M/W/F) ─► plan ─► check (1 parallel job per site) ─► publish
                         │ crawl + axe + link check        │ merge into `data` branch, 90-day history
                         │ screenshots + visual diff        │ detect regressions → GitHub issues
                         │ Lighthouse mobile + desktop      │ deploy site/ + data/ to GitHub Pages
```

- `site/` is the static dashboard: plain HTML, CSS and JS with no build step and no dependencies.
- Results are stored on a separate **`data`** branch, which is replaced by a single fresh commit each day. History is kept in `history.json`, so old screenshots never pile up in git.
- `main` contains only code and `sites.json`.

## Configuration (`sites.json`)

Values in `defaults` apply to every site. Any key can also be set on an individual site.

| Key | Default | Notes |
|---|---|---|
| `name`, `url` | — | Required for each site |
| `slug` | from name | Used in report URLs (`site.html?s=my-blog`) |
| `maxPages` | 300 | Crawl cap. Raise it for bigger sites; runtime grows roughly linearly |
| `maxDepth` | 10 | Maximum number of clicks from the homepage |
| `keyPages` | `[]` | Paths that are always run through Lighthouse and screenshotted |
| `lighthousePages` | 6 | Pages per site that get Lighthouse. Each page is run twice (mobile and desktop) at about 10–20 s per run |
| `screenshotPages` | 3 | Pages per site to screenshot on each device |
| `exclude` | `[]` | URL substrings or `/regex/` patterns to skip, such as `"/tag/"` or `"/cart"` |
| `checkExternalLinks` | true | Check every outbound link |
| `respectRobotsTxt` | true | Skip pages disallowed for `User-agent: *` |
| `useSitemap` | true | Also start the crawl from sitemap.xml, which finds pages nothing links to |
| `accessibilityScan` | true | Run axe-core on every page |
| `oversizedImageKB` | 300 | Size above which an image is flagged as heavy |
| `crawlConcurrency` | 4 | Pages audited in parallel |
| `alerts.scoreDrop` | 10 | Alert when a Lighthouse category falls this many points below its median over the last 7 runs |
| `alerts.lcpIncreaseMs` | 1000 | Alert when mobile LCP is this much slower than its median over the last 7 runs |
| `alerts.sslDaysWarning` | 14 | Alert when the certificate expires within this many days |
| `alerts.visualChangePercent` | 15 | Alert when this share of a screenshot's pixels changed since the previous run |
| `alerts.newBrokenLinks` / `newConsoleErrors` / `newA11yViolations` | 1 | Minimum number of *new* items needed to trigger an alert |

**What counts as a regression:** the site goes down, the SSL certificate becomes invalid or nears expiry, scores drop or LCP slows compared with the median of the last 7 runs (the median smooths out normal Lighthouse noise), or new broken links, broken images, JS errors, accessibility rules, mobile issues or large visual changes appear. Problems that already existed don't re-alert on every run. They stay visible on the dashboard instead.

**Health score (0–100):** 60% comes from Lighthouse (the four categories averaged, with mobile weighted at 60% and desktop at 40%). The other 40% comes from crawl findings, which lose points per broken link or image, JS error, accessibility rule, mobile issue and SEO issue, with a cap for each category. A site that is down scores 0. An invalid SSL certificate caps the score at 40.

## Run locally

```bash
npm ci
npx playwright install chromium      # or: export CHROME_PATH=/path/to/chrome
npm run check -- --site my-blog      # writes results/my-blog/
npm run aggregate                    # merges into data/, computes alerts
npm run serve                        # http://localhost:8000
```

`DRY_RUN=1 npm run issues` prints the issue text without creating anything.

**Test fixture:** `npm run test:fixture` starts a local site with seeded problems (broken links and images, a JS error, a heavy image, mobile overflow, contrast problems). Run `node test/fixture-server.mjs --day2` to add regressions. `test/sites.test.json` points at it.

## Good to know

- **Lab data, not field data.** Lighthouse simulates a mid-range phone on slow 4G from a GitHub runner. Watch the *trend* rather than the absolute number. For real-user metrics, check your Search Console Core Web Vitals report.
- **Uptime is checked once a day**, not every minute. Pair this with a free uptime pinger (UptimeRobot, Better Stack) if you need minute-level alerts.
- **Automated accessibility testing** catches around a third of WCAG issues. A clean result is a good baseline, not proof that the site is fully accessible.
- **Unverified links:** sites that block bots or require a login (HTTP 401, 403, 429, or LinkedIn's 999) are listed as "couldn't verify" instead of broken.
- **Single-page apps:** links are found from `<a href>` after JavaScript runs. Navigation driven only by click handlers won't be crawled. Add those pages to `keyPages` or your sitemap.
- **Password protection later:** GitHub Pages can't password-protect a site. When you need it, the simplest option is to put the Pages site behind **Cloudflare Access** on a custom domain (free for up to 50 users). Another option is to deploy `_site/` to Cloudflare Pages or Netlify, which both offer access controls. The workflow only needs its last deploy step swapped.

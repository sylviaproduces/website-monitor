# Private analytics dashboard

`Code.gs` and `Dashboard.html` run in Google Apps Script, so visitor numbers are never published:
only the Google account that deploys it can open it. `site/assets/track.js` is the tag on the sites.

1. Sign in at https://analytics.google.com, create an account (name it e.g. "Sylvia") and accept Google's terms.
   If it asks you to create a property, close that step; `setup` does it.
2. At https://script.google.com choose **New project**.
   In Project Settings, tick **Show "appsscript.json" manifest file in editor**.
3. Replace `appsscript.json` and `Code.gs` with the files here. Add an HTML file named `Dashboard` and paste in `Dashboard.html`.
4. Pick `setup` in the function menu, click **Run**, approve the permissions, and copy the IDs from the log.
5. Paste the IDs into `IDS` in `site/assets/track.js`, then publish the monitor.
6. **Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Only myself**.
7. Put the web app URL in `analyticsUrl` in `sites.json`.
8. Add this line before `</head>` on every page of each site (bloomvisuals.tv, watchthescoremovie.com, the portfolio):

   `<script async src="https://sylviaproduces.github.io/website-monitor/assets/track.js"></script>`

To leave your own visits out, open each site once with `?notrack=1` on every device you use.
If visitors from the EU or UK matter to you, add a cookie consent banner and a privacy notice.

## Watch The Score goals

The dashboard counts three goals for the movie site: email signups (only when the form shows success), trailer plays
and store click-throughs. Every site also lists addresses that showed a "not found" page. It also shows the signup funnel, trailer watch depth and, for shoppers who came from the
movie site, carts and sales in Bloom Shop. `track.js` reads these from the page's element IDs (`play-trigger`,
`notification-trigger`, `subscription-form`, `subscription-feedback`), so keep those names if the page is redesigned.

## Bloom Visuals (bloomvisuals.tv)

The dashboard's goals are quote requests, video plays and store click-throughs.
`generate_lead` fires only when the /vfx form confirms the request was sent; its value is the
low end of the estimate shown. Other events: `calculator_use`, `select_content` (effect picked),
`quote_button`, `quote_start`, `quote_submit`, `quote_error`, `quote_send_failed`, `project_open`,
`video_play`, `email_click`. If the form's element ids change (`tform`, `tdone`, `terr`, `total`),
update `site/assets/track.js`.

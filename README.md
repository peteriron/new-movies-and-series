# Ready to Watch

A dark, phone-first web app that lists new movies and series you can watch at home today, ranked by score. It runs on GitHub Pages as plain HTML, CSS and JavaScript, with no build step.

- **This month / This year:** titles that first became watchable at home in the last 30 days / 12 months. A new season counts; an old title moving to another service does not.
- **All time:** the highest-rated titles you can watch now, sortable by IMDb or Rotten Tomatoes.
- **Search:** any part of a title, story, genre or platform, across all lists, in the selected sort order.
- **Share:** a QR code on the Favorites tab opens the app with your favorites (up to 100). The list travels inside the link itself and is not stored anywhere.
- **Reset:** the Reset button, or a tap on the app title, restores the default search, filters, sorting and country.
- **Updates:** the app checks for a newer version when it opens and offers to load it. The reset button on the Favorites tab shows the version and has a manual check and a full reset that also clears the app's cached files.
- **Favorites:** stored in the browser on that device only.
- Cinema-only, unreleased and pre-order titles are left out.

## Install on a phone

- iPhone: open in Safari, Share, Add to Home Screen.
- Android: open in Chrome, menu, Add to Home screen.

## Run locally

    node scripts/fetch-data.mjs        # refresh data (Node 22+, no packages)
    python3 -m http.server 8000        # then open http://localhost:8000

To add a country, add its code to `ALL` in `scripts/fetch-data.mjs`, its name to `COUNTRIES` in `app.js` and an option in `index.html`. Global merges all of them.

`vendor/qrcode.js` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 by Kazuhiko Arase (MIT).

`node scripts/build.mjs` creates the deployed site in `_site/`, stamped with a version.

## Data

`.github/workflows/deploy.yml` refreshes the data and deploys once a day. A push to `main` deploys with the data that is already live, because JustWatch limits requests. To refresh by hand, run the workflow from the Actions tab. A snapshot is committed weekly as a fallback.

Availability, scores and covers come from JustWatch's undocumented public endpoint. It is tolerated for private, non-commercial use at best, and can change without notice. For anything commercial or permanent, replace `scripts/fetch-data.mjs` with an official source, such as the TMDB API (availability) plus OMDb (IMDb and Rotten Tomatoes scores).

Lists are sorted by IMDb rating by default, highest first; new titles need at least 1,000 IMDb votes. "IMDb + Rotten Tomatoes" averages both scores, and pulls titles with few votes towards an average score.

Not affiliated with JustWatch, IMDb or Rotten Tomatoes.

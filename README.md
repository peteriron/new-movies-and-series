# Ready to Watch

A dark, phone-first web app that lists new movies and series you can watch at home today, ranked by score. It runs on GitHub Pages as plain HTML, CSS and JavaScript, with no build step.

- **This month / This year:** titles that first became watchable at home in the last 30 days / 12 months. A new season counts; an old title moving to another service does not.
- **All time:** the highest-rated titles you can watch now, sortable by IMDb or Rotten Tomatoes.
- **Favorites:** stored in the browser on that device only.
- Cinema-only, unreleased and pre-order titles are left out.

## Install on a phone

- iPhone: open in Safari, Share, Add to Home Screen.
- Android: open in Chrome, menu, Add to Home screen.

## Run locally

    node scripts/fetch-data.mjs        # refresh data (Node 22+, no packages)
    python3 -m http.server 8000        # then open http://localhost:8000

To add a country, add its code to `COUNTRIES` in `scripts/fetch-data.mjs` and an option in `index.html`.

## Data

`.github/workflows/deploy.yml` refreshes the data and deploys every day and on every push to `main`. A snapshot is committed weekly as a fallback.

Availability, scores and covers come from JustWatch's undocumented public endpoint. It is tolerated for private, non-commercial use at best, and can change without notice. For anything commercial or permanent, replace `scripts/fetch-data.mjs` with an official source, such as the TMDB API (availability) plus OMDb (IMDb and Rotten Tomatoes scores).

"Best overall" averages the IMDb and Rotten Tomatoes scores, and pulls titles with few votes towards an average score.

Not affiliated with JustWatch, IMDb or Rotten Tomatoes.

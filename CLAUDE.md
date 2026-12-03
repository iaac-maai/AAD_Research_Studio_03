# Concrete Evidence: notes for Claude

Team project (IAAC MaAI, AAD Research Studio 03). A phone photo of a column's steel cage is checked against the bar
bending schedule and Eurocode 2 + 8 before the concrete is poured. Team: Akanksha (engineering rules, app UI,
website), Akshat (app and server), Diego (data and model).

## Where things are
- `03_app/`: the app (Cloudflare Pages + Functions + D1). Live at https://concrete-evidence.pages.dev.
  - `public/`: the UI (Akanksha). Pages: `login.html`, `index.html` (logo, then projects home: `home.js`, `home.css`),
    `project-new.html`, `check.html` (photograph, schedule, result, sign: `app.js`, `style.css`).
  - `functions/api/`: the server routes (check, checks, projects, cities, login, photos, reviews). `lib/`: shared code.
  - `schema.sql`: the database tables.
- `website/site/`: the scrolling presentation website (plain HTML/JS, no build). `website/storyboard/` is its design
  source from the Claude storyboard; `website/column3d/` is the 3D column (Three.js + Blender scripts).
- `concrete_evidence/`, `pipeline.py`: the Python check (codes, location rules, fixes). `team/`: each person's notes.

## Run locally (Windows, VS Code)
Needs Node.js (https://nodejs.org, LTS). The root `package.json` has shortcuts; in VS Code open the
**NPM SCRIPTS** panel in the Explorer (or run them in a terminal from the repo folder):
- `npm run app:setup` once: installs the app's tools and makes the local database.
- `npm run app`: the app at http://localhost:8788. Password: see `03_app/.dev.vars` (never committed).
  The first photo can take about a minute while the model server wakes up.
- `npm run website`: the website at http://localhost:8000.
PowerShell does not accept `&&` typed in the terminal: run commands one per line (inside npm scripts it is fine).

## Rules
- Do not rename element ids that `03_app/public/app.js` uses (e.g. `status`). If one must change, tell Akshat.
- Never commit `03_app/.dev.vars`, photos, model weights (`*.pt`) or the downloaded code PDFs.
- Look: black, white and greys only, no orange or other accent colour. Font: Archivo (wide), the C logo.
- App text: one short line saying what to do, where, and briefly why. No paragraphs.
- Website: very visual, no paragraphs, only real data with sources. Never invent numbers.
- Code rules come from the city the user enters (country, seismic level, then EC2 or EC8).
- Git: work on branch `akanksha-ui`, push it, open a pull request into `main` for Akshat to review.

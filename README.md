# Buildfjord

Buildfjord is a local-first GitHub Actions dashboard for people who want fast visibility into repository health without adding backend infrastructure first.

It connects through your existing GitHub CLI session, stores the token and tracked repositories in the browser, and keeps the UI focused on active runs, fresh failures, and the repositories you actually care about.

## Why Buildfjord

- Local-first setup: no database, no local OAuth app setup, no manual token env vars
- Fast signal: live pipeline updates, failure surfacing, and recent run context in one board
- Focused workflow: track only the repositories you choose, then keep them ordered by the latest run activity
- Practical foundation: includes tests, linting, and a GitHub Actions CI workflow so the repo is ready to evolve in public

## Current Features

- Login using your local `gh auth` session
- Browser-local storage for the GitHub token and tracked repositories
- Searchable repository picker in a modal
- Tracked repository cards ordered by recent workflow activity
- Live status updates for running workflows
- Recent run history per repository
- Failure alerts and a `Needs attention` summary
- CI workflow that runs lint, tests, and build

## How It Works

1. You authenticate locally with GitHub CLI:

```bash
gh auth login
```

2. Buildfjord reads that token through the local login route when you click `Login With GitHub`.

3. The app stores the token in `localStorage`, fetches repository and workflow data from the GitHub API, and keeps your tracked repository list in `localStorage` too.

This keeps setup simple for local use, but it also means the GitHub token is stored in the browser. That tradeoff is intentional for now and should be revisited before a broader public deployment.

## Getting Started

### Requirements

- Node.js 22+
- npm 11+
- GitHub CLI (`gh`) installed and authenticated

### Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

```bash
npm run dev
npm run lint
npm run test
npm run test:watch
npm run build
```

## CI

The repository includes a GitHub Actions workflow at [.github/workflows/ci.yml](/Users/ibot/Projects/buildfjord/.github/workflows/ci.yml) that runs:

- `npm ci`
- `npm run lint`
- `npm run test`
- `npm run build`

on pushes to `main` and on pull requests.

## Architecture Notes

- Framework: Next.js App Router
- Styling: Tailwind CSS v4 with custom global theme tokens
- Tests: Vitest
- Data source: GitHub REST API
- Auth model: local GitHub CLI token, then browser-local persistence
- Persistence model: browser `localStorage`

## Security Note

Buildfjord is optimized for local, personal use right now. Because it stores the GitHub token in `localStorage` and uses that token in client-initiated requests, it is not yet the right shape for a hardened multi-user deployment.

If you later turn this into a broader public product, the next step should be moving token handling to a server-side auth/session model.

## Roadmap

- Replace browser-local token storage with a safer server-managed session flow
- Add richer tests around UI behavior and modal interactions
- Add deploy-ready persistence for tracked repositories when multi-device sync is needed
- Add webhook-driven updates to reduce reliance on refresh polling inside the stream route

## License

MIT. See [LICENSE](/Users/ibot/Projects/buildfjord/LICENSE).

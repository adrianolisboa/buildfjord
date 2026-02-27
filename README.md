## CI Pulse Dashboard

A GitHub-backed dashboard for tracking GitHub Actions across the repositories you care about right now.

### What it does

- Authenticates with your GitHub account using your own GitHub OAuth app
- Lists your accessible repositories so you can choose which ones to track
- Saves your selected repositories in browser storage for a lightweight setup
- Shows each selected repository as a status card with the latest GitHub Actions run
- Polls every 10 seconds so running pipelines stay visibly live

### Environment

Copy `.env.example` to `.env.local` and provide:

```bash
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
SESSION_SECRET=...
```

In your GitHub OAuth App settings, use this callback URL:

```bash
http://localhost:3000/api/auth/github/callback
```

### Local development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Build check

```bash
npm run lint
npm run build
```

### Notes

- This app reads repository and workflow data through the GitHub REST API.
- Selected repositories are stored client-side; there is no database yet.
- The dashboard uses signed HTTP-only cookies for the GitHub session.

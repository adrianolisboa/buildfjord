# Contributing

Thanks for contributing to Buildfjord.

## Development Setup

1. Install dependencies:

```bash
npm install
```

2. Configure GitHub OAuth for local development:

```bash
cp .env.example .env.local
```

Use this callback URL in GitHub Developer Settings:

```bash
http://localhost:3000/api/auth/github/callback
```

Then add these values to `.env.local`:

```bash
GITHUB_CLIENT_ID=your_real_client_id
GITHUB_CLIENT_SECRET=your_real_client_secret
```

3. Start the app:

```bash
npm run dev
```

## Before Opening a Pull Request

Run the full local verification flow:

```bash
npm run ci:check
```

This runs:

- security audit
- lint
- tests
- production build

## Pull Request Guidelines

- Keep changes focused and reviewable
- Add or update tests when behavior changes
- Update the README when setup, security, or behavior changes
- Include screenshots for meaningful UI changes

## Project Direction

Buildfjord is moving toward a public-ready GitHub Actions dashboard. Changes that reduce operational risk, improve clarity, or make the project easier to deploy are preferred.

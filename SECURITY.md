# Security Policy

## Supported Scope

Buildfjord is currently optimized for local and early deployment scenarios. Security issues that affect:

- authentication
- session handling
- token exposure
- dependency vulnerabilities
- server-side request handling

should be reported.

## Reporting a Vulnerability

Do not open a public GitHub issue for security-sensitive reports.

Instead, contact the maintainer through [adrianolisboa.com](https://adrianolisboa.com) and include:

- a clear description of the issue
- impact and affected area
- reproduction steps
- any suggested mitigation

Use that private contact path and avoid public disclosure before a fix is available.

## Security Expectations

When changing auth or session behavior:

- do not move GitHub tokens into browser storage
- prefer server-managed sessions
- keep cookies `HttpOnly` and `SameSite=Lax` unless there is a clear reason to change them

Dependency updates should continue to pass:

```bash
npm run security:check
```

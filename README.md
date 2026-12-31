# Prizlo

Turn any backend repo into a **\$0/month, GitHub-Team-gated Web API UI, stateless 3-tool MCP server (`/mcp`), compact `llms-api.txt` feed, and PR breaking-change guardian** in under 2 minutes.

- **Zero OpenAPI** required: scans Express (`Zod`/`Joi`), Next.js App Router, and FastAPI (`Pydantic`) directly from source code.
- **Zero servers / databases**: deploys cleanly to Cloudflare Workers Free Tier (`100k req/day`, zero Durable Objects).
- **OWASP Agentic 5-lock security**: read-only MCP default, hard Prod kill-switch, immutable SHA-256 tool pinning, HMAC/OAuth 2.1 token isolation, and untrusted-response framing.

## Packages

| Package | Description |
| --- | --- |
| `@prizlo/core` | Pure JS/TS AST route and validator scanners (Node & browser safe) |
| `@prizlo/contract` | `llms-api.txt` generator, deterministic lockfile, breaking-change differ |
| `@prizlo/worker` | Cloudflare Workers runtime: GitHub Team OAuth, 3-tool `/mcp`, Stage proxy |
| `@prizlo/ui` | Pre-compiled React 19 + Tailwind v4 Obsidian-Stage Web API Playground (zero runtime deps, calm daily-driver UI) |
| `prizlo` | CLI: `init`, `build`, `dev`, `verify`, `diff`, `doctor` |

## Quickstart

```bash
npx prizlo init
npx prizlo dev
```

## Development

```bash
pnpm install
pnpm -r typecheck
pnpm -r build
pnpm -r test
pnpm run lint:browser-bundle
```

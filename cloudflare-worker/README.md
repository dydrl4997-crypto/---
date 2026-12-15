# DARK Cloudflare connectivity pilot v0.1.0

Separate read-only connectivity check. No credentials, private data, market data, scheduled jobs, order placement, storage, or existing scanner integration. The public health response indicates only Worker reachability; it does not imply the market data pipeline is healthy.

Cloudflare Workers Builds: project name dark-trading-lab; root directory cloudflare-worker; build command node --test worker.test.mjs; deploy command npx wrangler deploy; preview builds off. Select the pilot branch if the setup UI permits, otherwise merge only after owner approval. Do not add secrets to this public repository.

Local verification: Node 22.16.0, node --test worker.test.mjs (8 passed), node --check worker.mjs. Wrangler deployment and remote smoke tests remain pending. After deployment, GET /health must return 200 with market_data=not_connected and trading=disabled; GET /trade must return 404; POST /health must return 405. Stop on failure. No existing scanner files or workflows changed.

## Deployment retry checklist

- Set production branch to `dark-cloudflare-pilot` and save; root directory must be `cloudflare-worker`.
- Do not retry historical `main` builds: Cloudflare retries their original branch and commit. A fresh push on the configured production branch should trigger a new build.
- 2026-12-15 re-verification: Node v22.16.0, 8/8 tests passed, syntax check passed. Local worker and test Git blob hashes match the committed files (04e9d88a41ad5f7c76ff2a5f0ec45093459ea12c and 3fe1ed4e5a26c3126fb505d4559d26f47c8b8cd0). No runtime code changes. Remote deployment remains unverified.

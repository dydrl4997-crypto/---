# DARK Cloudflare connectivity pilot v0.1.0

Separate read-only connectivity check. No credentials, private data, market data, scheduled jobs, order placement, storage, or existing scanner integration. The public health response indicates only Worker reachability; it does not imply the market data pipeline is healthy.

Cloudflare Workers Builds: project name dark-trading-lab; root directory cloudflare-worker; build command node --test worker.test.mjs; deploy command npx wrangler deploy; preview builds off. Select the pilot branch if the setup UI permits, otherwise merge only after owner approval. Do not add secrets to this public repository.

Local verification: Node 22.16.0, node --test worker.test.mjs (8 passed), node --check worker.mjs. Wrangler deployment and remote smoke tests remain pending. After deployment, GET /health must return 200 with market_data=not_connected and trading=disabled; GET /trade must return 404; POST /health must return 405. Stop on failure. No existing scanner files or workflows changed.

const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
}
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/' && pathname !== '/health') return json({ error: 'NOT_FOUND' }, 404);
    if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { allow: 'GET' });
    return json({ service: 'dark-trading-lab', version: '0.1.0', status: 'ok', stage: 'connectivity-pilot', market_data: 'not_connected', trading: 'disabled', checked_at: new Date().toISOString() });
  }
};

const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
function json(body, status = 200, extra = {}) { return new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } }); }
import { dashboard } from './dashboard.mjs';
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (!['/', '/health', '/dashboard', '/api/status'].includes(pathname)) return json({ error: 'NOT_FOUND' }, 404);
    if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { allow: 'GET' });
    if (pathname === '/dashboard') return new Response(dashboard, { headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" } });
    if (pathname === '/api/status') return json({ schema: 1, service: 'dark-trading-lab', server: 'ok', market_data: 'not_connected', trading: 'disabled', scan: { state: 'not_configured', interval_minutes: 15, offset_minutes: 1, last_completed_at: null, next_run_at: null, counts: null }, checked_at: new Date().toISOString() });
    return json({ service: 'dark-trading-lab', version: '0.1.0', status: 'ok', stage: 'connectivity-pilot', market_data: 'not_connected', trading: 'disabled', checked_at: new Date().toISOString() });
  }
};

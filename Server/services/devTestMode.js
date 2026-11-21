const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const loopback = address => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
function configured() {
  return process.env.NODE_ENV === 'development' && process.env.AI_DEV_TEST_MODE === 'true';
}
function eligible(req) {
  if (!configured() || !req.user?.id || !loopback(req.socket?.remoteAddress) || !loopback(req.socket?.localAddress)) return false;
  // Never trust forwarded addresses or a reverse proxy for this exception.
  if (['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'].some(key => req.headers[key])) return false;
  try {
    const host = new URL(`http://${req.headers.host}`).hostname;
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return false;
    if (req.headers.origin && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(req.headers.origin).hostname)) return false;
  } catch { return false; }
  return (process.env.AI_DEV_TEST_USER_IDS || '').split(',').map(id => id.trim()).includes(String(req.user.id));
}
function runAuthenticated(req, next) {
  return context.run({ userId: String(req.user.id), relaxed: eligible(req) }, next);
}
function active(userId) {
  const current = context.getStore();
  return configured() && current?.relaxed === true && current.userId === String(userId);
}
module.exports = { configured, eligible, runAuthenticated, active };

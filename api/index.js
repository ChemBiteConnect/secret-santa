// Vercel entry point. If the server fails to start (e.g. a missing env var), say why
// instead of an opaque FUNCTION_INVOCATION_FAILED. The message never contains secrets.
let handler;
try {
  handler = require('../server.js');
} catch (e) {
  const msg = 'Startup error: ' + (e && e.message ? e.message : String(e));
  console.error(e);
  handler = (req, res) => {
    res.statusCode = 500;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.end(msg);
  };
}
module.exports = handler;

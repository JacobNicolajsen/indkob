/** Sender fejl fra async-handlers videre til fejlhåndteringen i app.js — ellers stopper de serveren */
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { asyncRoute };

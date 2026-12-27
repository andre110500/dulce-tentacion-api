const crypto = require("crypto");

function tokensEqual(provided, expected) {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Protege la escritura del estado del local con un token compartido entre la
// API y el bot/control por Telegram (header Authorization: Bearer <token> o
// x-status-token). El GET /status es público para la web.
function requireStatusToken(req, res, next) {
  const expected = process.env.STORE_STATUS_TOKEN;
  if (!expected) {
    return res.status(503).json({
      error: "STORE_STATUS_TOKEN no configurado en la API",
    });
  }

  const authorization = req.headers.authorization || "";
  const provided = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : req.headers["x-status-token"];

  if (!provided || !tokensEqual(provided, expected)) {
    return res.status(401).json({ error: "No autorizado" });
  }

  return next();
}

module.exports = { requireStatusToken };

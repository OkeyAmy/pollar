/**
 * Single-origin reverse proxy for the Tally container.
 *
 * Render (and other sandboxes) would not execute the Caddy binary copied from
 * the Alpine image, so the production image uses this small Node proxy instead.
 * Routes match the old Caddyfile:
 *
 *   /api/* and /health  -> API on 4000
 *   /depot*             -> depot on 3001
 *   everything else     -> web on 3000
 *
 * Node streams both directions, so Server-Sent Events are not buffered.
 */
import http from "node:http";

const PORT = Number(process.env.PORT ?? 8080);
const API = "http://127.0.0.1:4000";
const WEB = "http://127.0.0.1:3000";
const DEPOT = "http://127.0.0.1:3001";

function targetFor(url) {
  if (url === "/health" || url.startsWith("/api/")) return API;
  if (url === "/depot" || url.startsWith("/depot/")) return DEPOT;
  return WEB;
}

function proxy(req, res) {
  const target = new URL(targetFor(req.url ?? "/"));
  const headers = {
    ...req.headers,
    host: target.host,
    "x-forwarded-for": req.socket.remoteAddress ?? "",
    "x-forwarded-host": req.headers.host ?? "",
    "x-forwarded-proto": "https",
  };

  const upstream = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: req.url,
      headers,
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    },
  );

  upstream.on("error", (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    }
    res.end(`Bad gateway: ${error.message}`);
  });

  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  try {
    proxy(req, res);
  } catch (error) {
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end(`Proxy error: ${error instanceof Error ? error.message : String(error)}`);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[tally] proxy listening on ${PORT}`);
});

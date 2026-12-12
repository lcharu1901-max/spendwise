// Minimal Supabase-style gateway: /rest/v1 -> PostgREST, /auth/v1 -> GoTrue. Dev/test only.
import http from "node:http";
const routes = [["/rest/v1", 54330], ["/auth/v1", 54340]];
http.createServer((req, res) => {
  const route = routes.find(([p]) => req.url === p || req.url.startsWith(p + "/") || req.url.startsWith(p + "?"));
  if (!route) { res.writeHead(404).end("not found"); return; }
  const path = req.url.slice(route[0].length) || "/";
  const headers = { ...req.headers, host: `127.0.0.1:${route[1]}` };
  // Like Supabase's gateway: an apikey without a user token becomes the bearer token.
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const up = http.request({ host: "127.0.0.1", port: route[1], path: path.startsWith("/") ? path : "/" + path, method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end("upstream unavailable"); });
  req.pipe(up);
}).listen(54321, "127.0.0.1");

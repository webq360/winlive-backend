# Redis rate limiting

On Windows, `npm run dev` now starts a workspace-local Redis-compatible Memurai Developer process automatically if default local Redis is unavailable. You can also run `npm run redis:start` or check it with `npm run redis:status`. Docker and WSL are not required for this development option. The official NuGet package is downloaded on first use, its checksum and vendor executable signature are checked, and runtime files, logs, and AOF data stay under ignored `.local/redis/`. The process binds only to `127.0.0.1:6379`, with 256 MB maximum memory and `noeviction`.

Memurai Developer is for development/testing, has a 10-day uptime limit, and must not be used for production. See the [vendor package](https://www.nuget.org/packages/MemuraiDeveloper/4.1.7) and [Memurai editions](https://www.memurai.com/get-memurai). For production, configure a private Redis service through `REDIS_URL`. Automatic local startup does not run in production or replace a configured remote Redis service.

Start a local Redis server with Docker, then start the backend:

```sh
docker compose -f compose.redis.yml up -d
npm run dev
```

Development defaults to `redis://127.0.0.1:6379`. Production requires `REDIS_URL` in the backend environment. Use the provider's `rediss://` URL for TLS and keep credentials server-side. All backend instances must use the same Redis database and `RATE_LIMIT_PREFIX`. Use a different prefix for staging.

Defaults are per client IP (IPv6 addresses are grouped by the library):

| Policy | Limit | Window |
| --- | --- | --- |
| API, including employee/dashboard aliases | 600 requests | 1 minute |
| Login, registration, password, PIN, email verification, employee login | 20 attempts | 15 minutes |
| Password reset requests and email OTP request/confirmation | 5 attempts | 15 minutes |

Policies stack and count successful and failed requests. Normal authenticated profile reads do not consume the authentication budget. `/health`, `/api/health`, static files, and CORS preflight are excluded. Socket.IO messages are outside this HTTP limiter's scope.

The `.env.example` lists all limits and window settings. Requests over the limit return HTTP 429 with JSON, `Retry-After`, and standard `RateLimit` headers. Redis failure returns HTTP 503 instead of allowing uncounted traffic; the server will not start without Redis. The client retries a lost connection five times; restart the backend if those retries are exhausted.

`TRUST_PROXY=false` is the default for direct access. Behind a reverse proxy, configure its trusted IP/CIDR (comma-separated for multiple proxies) or the exact hop count, e.g. `TRUST_PROXY=1` for exactly one proxy. The backend must only be reachable through that proxy when using hop counts. Do not use `true` or trust arbitrary forwarded headers; make sure the proxy replaces client-supplied forwarding headers.

The local Compose service only publishes Redis on loopback, persists counters, and uses `noeviction` so memory pressure cannot silently discard limits. For production use a private authenticated Redis service. The Redis account needs script loading/execution plus the counter/TTL commands used by `rate-limit-redis`.

Run `npm run test:rate-limit`. To additionally test shared counters and expiry against a real Redis server, set `REDIS_TEST_URL`; tests use unique prefixes and remove only their own keys.

Implementation follows the [official Redis store integration](https://github.com/express-rate-limit/rate-limit-redis).

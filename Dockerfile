# Guardrail web app (checker, rules, activity, API for the Chrome extension).
# The MCP server runs on the host instead (agents start it over stdio); see INSTALL.md.
#
#   docker compose up -d --build   # reads FIREWORKS_API_KEY from .env.local when the container starts
#   docker run -d -p 127.0.0.1:3000:3000 -e FIREWORKS_API_KEY -v guardrail-data:/app/data guardrail:local
#
# The key is never baked into the image: it is only read from the environment when the container starts.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund \
 && rm -rf .next/cache

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    GUARDRAIL_HOME=/app
# Only what `next start` needs: the build, production dependencies, the config
# (it imports src/lib/security-headers.ts), default rules and the saved examples.
COPY --from=build --chown=root:root /app/package.json /app/next.config.ts /app/rules.json ./
COPY --from=build --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/.next ./.next
COPY --from=build --chown=root:root /app/src ./src
COPY --from=build --chown=root:root /app/examples ./examples
# Your rules, activity log and owner token live in the data volume, owned by the unprivileged user.
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]
USER node
EXPOSE 3000
# Binds 0.0.0.0 inside the container so Docker can forward the port; compose publishes it on
# 127.0.0.1 only, and the app still refuses requests whose Host header isn't localhost.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]

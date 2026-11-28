# syntax=docker/dockerfile:1
# ------------------------------- build stage -------------------------------
FROM node:20-bookworm-slim AS build

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci --no-audit --no-fund

COPY apps/web ./apps/web

# The BFF reads API_INTERNAL_URL at request time; no API URL is baked in.
RUN npm run build -w @jola/web

# ------------------------------ runtime stage ------------------------------
FROM node:20-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./.next/static

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/api/auth/me').then(()=>process.exit(0)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]

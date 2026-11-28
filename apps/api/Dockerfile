# syntax=docker/dockerfile:1
# ------------------------------- build stage -------------------------------
FROM node:20-bookworm-slim AS build

WORKDIR /app

# Install dependencies from the lockfile (workspaces).
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
RUN npm ci --no-audit --no-fund

# API application + Prisma schema.
COPY apps/api ./apps/api
RUN npx prisma generate --schema apps/api/prisma/schema.prisma
RUN npm run build -w @jola/api

# ------------------------------ runtime stage ------------------------------
FROM node:20-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3001

WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api

# Prisma client is generated inside node_modules/.prisma by prisma generate.
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Apply migrations on startup, then start the API. A real deployment should run
# migrations as a separate job so multiple replicas never race on the schema.
CMD ["sh", "-c", "npx prisma migrate deploy --schema apps/api/prisma/schema.prisma && node apps/api/dist/main.js"]

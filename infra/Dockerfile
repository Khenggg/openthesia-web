# syntax=docker/dockerfile:1.7
FROM oven/bun:1.2-alpine AS builder
WORKDIR /app

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN bun install --frozen-lockfile || bun install

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN bun build apps/api/src/server.ts --outdir /out --target=bun --minify

FROM gcr.io/distroless/base-debian12:nonroot
WORKDIR /app

COPY --from=builder /usr/local/bin/bun /usr/local/bin/bun
COPY --from=builder /out/server.js /app/server.js

ENV NODE_ENV=production \
    PORT=8787
EXPOSE 8787

USER nonroot:nonroot
ENTRYPOINT ["/usr/local/bin/bun", "run", "/app/server.js"]

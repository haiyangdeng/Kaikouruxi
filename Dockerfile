FROM docker.m.daocloud.io/library/node:22-alpine AS dependencies

WORKDIR /app
RUN apk add --no-cache python3 make g++ \
  && corepack enable \
  && corepack prepare pnpm@11.19.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile

FROM docker.m.daocloud.io/library/node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node admin ./admin
COPY --chown=node:node content ./content
COPY --chown=node:node miniprogram ./miniprogram
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node server ./server

RUN mkdir -p /data/audio /data/backups && chown -R node:node /data

USER node
EXPOSE 3100

CMD ["node", "scripts/dev-server.mjs"]

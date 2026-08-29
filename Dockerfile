FROM docker.m.daocloud.io/library/node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY --chown=node:node admin ./admin
COPY --chown=node:node content ./content
COPY --chown=node:node miniprogram ./miniprogram
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node server ./server

RUN mkdir -p /data && chown node:node /data

USER node
EXPOSE 3100

CMD ["node", "scripts/dev-server.mjs"]

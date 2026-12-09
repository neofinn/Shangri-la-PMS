# Shangri-la PMS - container image for a NAS (Synology, QNAP, TrueNAS, Unraid…) or any Docker host.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/pms.db

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY db.js server.js seed.js ./
COPY public ./public

# The database and its daily backups live here: map it to a folder on the NAS.
VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "--no-warnings", "server.js"]

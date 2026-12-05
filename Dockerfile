# Two images from one file:
#   web      serves the site with nginx
#   updater  updates prices once a day
# docker-compose.yml builds and runs both. Both share the folder with prices.json.

# ---------- Website ----------
FROM nginx:1.27-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/
# Owned by user 1000, the updater's user, so the updater can replace prices.json in the shared volume.
RUN chown -R 1000:1000 /usr/share/nginx/html/data
HEALTHCHECK --interval=1m --timeout=5s CMD wget -q --spider http://127.0.0.1/ || exit 1

# ---------- Price updater ----------
FROM node:24-alpine AS updater
# CellphoneS is read with curl. It still checks TLS certificates.
RUN apk add --no-cache curl
WORKDIR /app
COPY --chown=node:node scripts/ scripts/
COPY --chown=node:node public/ public/
COPY --chown=node:node manual-prices.json ./
ENV UPDATE_HOURS=24
USER node
CMD ["node", "scripts/schedule.mjs"]

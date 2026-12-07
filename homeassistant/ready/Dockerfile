# Supervisor no longer provides BUILD_FROM: the base image is set here.
FROM node:22-alpine

ARG BUILD_VERSION
ARG BUILD_ARCH

WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app/ ./

ENV NODE_ENV=production
CMD ["node", "--disable-warning=ExperimentalWarning", "ha-start.mjs"]

LABEL \
  io.hass.version="${BUILD_VERSION}" \
  io.hass.type="app" \
  io.hass.arch="aarch64|amd64"

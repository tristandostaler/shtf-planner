# Home Assistant builds this on the device. It needs nothing from the build folder: it downloads the
# source for this version (git tag v<version>) from GitHub, builds the web client, then keeps only
# what the server needs at runtime.
# Supervisor no longer provides BUILD_FROM: the base image is set here.
FROM node:22-alpine AS build

ARG BUILD_VERSION
# Override to build from another source tarball (used for local testing).
ARG SOURCE_URL=https://github.com/tristandostaler/shtf-planner/archive/refs/tags/v${BUILD_VERSION}.tar.gz

WORKDIR /src
RUN test -n "${BUILD_VERSION}" || { echo "BUILD_VERSION is not set" >&2; exit 1; } \
  && wget -qO- "${SOURCE_URL}" | tar -xz --strip-components=1
RUN npm ci --no-audit --no-fund && npm run build

FROM node:22-alpine

ARG BUILD_VERSION
ARG BUILD_ARCH

WORKDIR /app
COPY --from=build /src/package.json /src/package-lock.json ./
# --omit=optional: pdf.js only reads text on the server, so it needs no native canvas.
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund && npm cache clean --force
COPY --from=build /src/server ./server
COPY --from=build /src/shared ./shared
COPY --from=build /src/dist ./dist
COPY --from=build /src/ready/ha-start.mjs ./ha-start.mjs

ENV NODE_ENV=production
CMD ["node", "--disable-warning=ExperimentalWarning", "ha-start.mjs"]

LABEL \
  io.hass.version="${BUILD_VERSION}" \
  io.hass.type="app" \
  io.hass.arch="aarch64|amd64"

FROM node:22-slim AS base

# node-mapnik prebuilt binaries need glibc + a few shared libs.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        libstdc++6 \
        libicu72 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependencies layer (cached on unchanged package.json).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Source + assets.
COPY cartocss ./cartocss
COPY data ./data
COPY public ./public
COPY server ./server

# Pre-generate the 500 k CSV and compile CartoCSS → XML at build time
# so container boot is fast and the data layer is deterministic.
RUN node data/generate.js 500000 \
    && node node_modules/carto/bin/carto cartocss/project.mml > cartocss/style.xml

ENV NODE_ENV=production \
    PORT=8080

EXPOSE 8080
CMD ["node", "server/index.js"]

# Layerholm as a Docker container – for Synology, QNAP, Unraid, TrueNAS, Raspberry Pi, Windows/Mac (Docker Desktop)
# Ready-made image: ghcr.io/layerholm/layerholm (docker compose pull, then docker compose up -d; see docker-compose.yml)
# Build and start it yourself: docker compose up -d --build   (in the folder with docker-compose.yml, see there)
# Which packages are in the image and under which license (with the source offer) is in the image under /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md.
# Label "licenses" (SPDX expression): the license of Layerholm itself plus a LicenseRef for the packages listed in THIRD-PARTY-IMAGE.md.
# Data: the path in the container is always /data. The folder on the host is free to choose (Compose: ./data, Unraid: /mnt/user/appdata/layerholm).
#   Without a mounted folder the data stays in the container and is lost when the container is created again.
# Two sources, one layout: in the clone of the repository and in the unpacked layerholm.tar.gz everything is in the folder layerholm/ (program, Dockerfile and
#   the guest gateway in layerholm/gateway/). The build context is always this folder. Without Compose: cd layerholm, then docker build -t layerholm .
FROM node:24-alpine

# "source" links the package on ghcr.io to the repository. The workflow .github/workflows/docker-image.yml adds version and commit.
LABEL org.opencontainers.image.source="https://github.com/layerholm/layerholm" \
      org.opencontainers.image.title="Layerholm" \
      org.opencontainers.image.licenses="AGPL-3.0-only AND LicenseRef-THIRD-PARTY-IMAGE.md"

# python3: read order mails · samba-client: backup copy to the NAS · ffmpeg: camera image H2D/H2C/X1
# tzdata: local time · su-exec: keep running without root after the start · wget: health check
# clamav: virus scan for guest uploads (the app loads the signatures itself into /data/clamav, only when print wishes are on)
# tesseract-ocr + tesseract-ocr-data-deu: text recognition, reads photos and scanned purchase receipts (lib/billing/receipt-reader.js)
RUN apk add --no-cache python3 samba-client ffmpeg tzdata su-exec wget clamav font-dejavu tesseract-ocr tesseract-ocr-data-deu

# License list and source offer for the packages installed with apk (GPL: clamav, samba-client, ffmpeg, wget, BusyBox). The script reads the package database and
# stops the build if a package would be missing from the list. Result: /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md
COPY docker-licenses.sh /tmp/docker-licenses.sh
RUN mkdir -p /usr/share/doc/layerholm \
 && sh /tmp/docker-licenses.sh > /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md \
 && rm -f /tmp/docker-licenses.sh
# Full texts of GPL and LGPL: these licenses ask for a copy next to the programs, the Alpine packages may leave them out
COPY licenses /usr/share/doc/layerholm/licenses

# GATEWAY_DOCKER=1 (D4, a11a-5): tells the gateway that it runs under Docker. Behind the port proxy of Docker all guests seem to come from
# one address in the Docker network; the gateway counts every guest there as "outside" by default. Only networks from GATEWAY_INNER_NETWORKS count as "inside".
ENV NODE_ENV=production \
    LAYERHOLM_CONTAINER=1 \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    PRINTFILES_DIR=/data/printfiles \
    TZ=Europe/Berlin \
    PYTHONDONTWRITEBYTECODE=1 \
    GATEWAY_DOCKER=1

WORKDIR /app
COPY server.js package.json LICENSE NOTICE THIRD-PARTY.md CHANGELOG.md VERSION* ./
COPY public ./public
COPY lib ./lib
COPY ai ./ai
COPY shared ./shared
COPY legacy ./legacy
# Scale to build yourself (instructions, printed parts, firmware): in the package scale-kit/ is next to this Dockerfile; in the clone the folder is not here (the files
# are in ../scale there, outside the build context). LICENSE is only there so the command does not fail without scale-kit/; the app shows the area
# only when BUILD.md is there.
COPY LICENSE scale-kit* ./scale-kit/
# Guest gateway (optional, GATEWAY_ENABLED=1): second process under its own user "gateway" (number 10100 as with its old name, the files in the data folder keep their owner), see docker-entrypoint.sh
COPY gateway ./gateway
COPY docker-entrypoint.sh /usr/local/bin/layerholm-start
RUN chmod 755 /usr/local/bin/layerholm-start \
 && deluser --remove-home node 2>/dev/null; delgroup node 2>/dev/null; \
    addgroup -S layerholm && adduser -S -G layerholm -h /data layerholm \
 && addgroup -S -g 10100 gateway && adduser -S -u 10100 -G gateway -H -h /data/gateway gateway

# /data is the data folder in the container. Mount a folder of the host there (Compose: ./data:/data), otherwise the data is lost when the container is created again.
VOLUME ["/data"]
EXPOSE 3000
# 3100: guest port of the gateway (only with GATEWAY_ENABLED=1; never to the internet without an HTTPS proxy)
EXPOSE 3100
# Port from the environment – whoever changes PORT (e.g. because 3000 is taken on the NAS) still stays "healthy".
# /health instead of "/": answers even with APP_PASSWORD without a login (otherwise 401 → permanently "unhealthy").
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/health" || exit 1
ENTRYPOINT ["layerholm-start"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]

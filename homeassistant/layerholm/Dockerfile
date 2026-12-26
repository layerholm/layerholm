# Add-on image: built like the Dockerfile of the app; the program is in ./app when the package is built
# Base image fixed to node:24-alpine (exists for amd64 and aarch64). Not through BUILD_FROM: newer Supervisor versions
# pass their own Alpine image there without Node.js ("su-exec: node: No such file or directory").
FROM node:24-alpine

# tesseract-ocr + tesseract-ocr-data-deu: text recognition for photos and scanned purchase receipts (lib/billing/receipt-reader.js), as in the Docker image (bt10-12)
RUN apk add --no-cache python3 samba-client ffmpeg tzdata su-exec wget clamav font-dejavu tesseract-ocr tesseract-ocr-data-deu \
 && node --version

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    PRINTFILES_DIR=/share/layerholm \
    PYTHONDONTWRITEBYTECODE=1 \
    GATEWAY_DOCKER=1

WORKDIR /app
COPY app/ ./
COPY app/docker-entrypoint.sh /usr/local/bin/layerholm-start
RUN chmod 755 /usr/local/bin/layerholm-start \
 && (deluser --remove-home node 2>/dev/null; delgroup node 2>/dev/null; true) \
 && addgroup -S layerholm && adduser -S -G layerholm -h /data layerholm \
 && addgroup -S -g 10100 gateway && adduser -S -u 10100 -G gateway -H -h /data/gateway gateway

EXPOSE 3000
ENTRYPOINT ["layerholm-start"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]

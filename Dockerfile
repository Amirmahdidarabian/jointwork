# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN JOINTWORK_DOCKER_BUILD=1 npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    JW_KNOWLEDGE_ROOT=/app/rag-resources \
    PATH=/opt/venv/bin:$PATH

# Linux-native dependencies for PDF extraction, OCR and semantic knowledge search.
RUN apt-get update \
    && apt-get install -y --no-install-recommends tar python3 python3-venv libgomp1 libtesseract5 liblept5 \
    && python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir pymupdf tesserocr numpy onnxruntime tokenizers \
    && /opt/venv/bin/python -I -c "import pymupdf, tesserocr, numpy, onnxruntime, tokenizers" \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/rag-resources ./rag-resources
RUN mkdir -p .jointwork-data .next/cache && chown -R node:node .jointwork-data .next/cache

COPY ops/storage.cjs ./ops/storage.cjs
RUN node -e "require('pg')"
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/api/auth/session').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

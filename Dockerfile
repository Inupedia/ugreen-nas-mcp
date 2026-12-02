FROM node:22-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && mkdir -m 0700 /data \
    && chown node:node /data
COPY src/ ./src/
COPY scripts/ ./scripts/
# Default backend is the in-process SDK. Set UGREEN_MCP_BACKEND=unc only for the optional image.
ENV UGREEN_MCP_DATA_DIR=/data \
    UGREEN_MCP_BACKEND=sdk \
    UGREEN_MCP_BIND=0.0.0.0 \
    UGREEN_MCP_PORT=3789
USER node
EXPOSE 3789
VOLUME ["/data"]
ENTRYPOINT ["node", "src/main.js"]
CMD ["serve"]

# Optional compatibility image. Build with: docker build --target with-unc
# Then set UGREEN_MCP_BACKEND=unc. The default image above does not install unc.
FROM base AS with-unc
USER root
ARG UNC_VERSION
RUN if [ -n "$UNC_VERSION" ]; then \
      node scripts/install-unc.js /opt/unc --version "$UNC_VERSION"; \
    else \
      node scripts/install-unc.js /opt/unc; \
    fi \
    && cp /opt/unc/unc /usr/local/bin/unc \
    && chown node:node /usr/local/bin/unc
ENV UGREEN_MCP_BACKEND=unc \
    UGREEN_MCP_UNC_BIN=/usr/local/bin/unc
USER node

FROM base

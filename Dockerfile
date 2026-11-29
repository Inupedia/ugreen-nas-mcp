FROM node:22-bookworm-slim AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && mkdir -m 0700 /data \
    && chown node:node /data
COPY src/ ./src/
COPY scripts/ ./scripts/

FROM base AS unc
ARG UNC_VERSION
RUN if [ -n "$UNC_VERSION" ]; then \
      node scripts/install-unc.js /opt/unc --version "$UNC_VERSION"; \
    else \
      node scripts/install-unc.js /opt/unc; \
    fi

FROM base
COPY --from=unc --chown=node:node /opt/unc/ /usr/local/bin/
ENV UGREEN_MCP_DATA_DIR=/data \
    UGREEN_MCP_UNC_BIN=/usr/local/bin/unc \
    UGREEN_MCP_BIND=0.0.0.0 \
    UGREEN_MCP_PORT=3789
USER node
EXPOSE 3789
VOLUME ["/data"]
ENTRYPOINT ["node", "src/main.js"]
CMD ["serve"]

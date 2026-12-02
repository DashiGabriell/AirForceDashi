# Air Force Dashi match server. Build the bundle first: npm run build -w @afd/game-server
FROM node:22-alpine
WORKDIR /app
COPY server.mjs .
ENV NODE_ENV=production \
    PORT=2567
USER node
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:2567/health || exit 1
CMD ["node", "server.mjs"]

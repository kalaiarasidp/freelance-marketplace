# Multi-stage Dockerfile for SkillBridge Express + Socket.IO API server
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

RUN npm ci --workspace=@skillbridge/server --include-workspace-root=false

COPY tsconfig.base.json* ./
COPY server/tsconfig.json ./server/tsconfig.json
COPY server/src ./server/src

RUN npm run build --workspace=@skillbridge/server

FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV UPLOAD_DIR=/app/uploads

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

RUN npm ci --omit=dev --workspace=@skillbridge/server --include-workspace-root=false \
  && mkdir -p /app/uploads \
  && chown -R node:node /app

COPY --from=builder --chown=node:node /app/server/dist ./server/dist

USER node
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/health/ready || exit 1

CMD ["node", "server/dist/index.js"]

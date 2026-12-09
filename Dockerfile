# syntax=docker/dockerfile:1
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json tsconfig.json ./
COPY server ./server
COPY src/shared ./src/shared
EXPOSE 8080
# Shared projects live in DATA_DIR (a Fly volume mounted at /data). The volume
# is mounted root-owned, so start as root, hand /data to the node user, then
# drop privileges before starting the server.
ENV DATA_DIR=/data
CMD ["sh", "-c", "mkdir -p \"$DATA_DIR\" && chown node:node \"$DATA_DIR\" && exec setpriv --reuid=node --regid=node --init-groups node_modules/.bin/tsx server/index.ts"]

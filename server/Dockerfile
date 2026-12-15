# Etapa de compilación: instala el monorepo y compila shared + server.
FROM node:24-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY shared shared
COPY server server
RUN npm run build -w @pqr/shared && npm run build -w @pqr/server
RUN npm prune --omit=dev

# Etapa de ejecución: solo dependencias de producción y artefactos.
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/shared/package.json shared/package.json
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/drizzle server/drizzle

RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
USER node
EXPOSE 3000
WORKDIR /app/server

CMD ["node", "dist/main.js"]

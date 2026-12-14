# Etapa de compilación: instala el monorepo y compila shared + client.
FROM node:26-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY shared shared
COPY client client
RUN npm run build -w @pqr/shared && npm run build -w @pqr/client

# Etapa de ejecución: Nginx sirve el SPA y hace de proxy hacia la API.
FROM nginx:1.27-alpine AS runtime
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 80

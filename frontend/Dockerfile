ARG NODE_IMAGE=node:22-bookworm-slim
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:stable-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY angular.json tsconfig.json tsconfig.app.json ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM ${NGINX_IMAGE}
# The base image is rebuilt less often than nginx publishes security fixes: install them here.
# nginx comes from its own signed repository, everything else from Alpine.
# The optional modules are unused, and pinned to the older nginx.
ARG NGINX_VERSION=1.30.9-r1
USER root
RUN apk del --no-cache nginx-module-geoip nginx-module-image-filter nginx-module-njs nginx-module-xslt \
  && apk upgrade --no-cache \
  && apk add --no-cache -X "https://nginx.org/packages/alpine/v$(cut -d. -f1,2 /etc/alpine-release)/main" "nginx=${NGINX_VERSION}" \
  && nginx -v \
  && chown -R 101:0 /etc/nginx/conf.d
USER 101
# The entrypoint of the image turns the template into conf.d/default.conf.
ENV API_URL=http://api:3000 \
  NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
  NGINX_ENVSUBST_FILTER="^(API_URL|NGINX_LOCAL_RESOLVERS)$"
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/agrisense-web/browser /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

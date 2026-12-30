# Build the web app, then serve the static files over HTTP and HTTPS with an unprivileged nginx.
# The target `live` is another image: the relay that shows the boards of a room to other phones.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# When `make deprovision` ran last: the app forgets the game saved before
ARG VITE_DEPROVISIONED
RUN npm run build

FROM node:22-alpine AS live
WORKDIR /app
COPY package.json ./
COPY server ./server
USER node
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=1s \
  CMD wget -q -O /dev/null http://127.0.0.1:8090/live/info
CMD ["node", "server/index.js"]

# The last one is the default: `docker build .` makes the web app
FROM nginxinc/nginx-unprivileged:stable-alpine
USER root
RUN apk add --no-cache openssl
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 docker/create-certificate.sh /docker-entrypoint.d/05-create-certificate.sh
COPY --from=build /app/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080 8443
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=1s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ && wget -q -O /dev/null --no-check-certificate https://127.0.0.1:8443/

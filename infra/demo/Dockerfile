# Built from the repository root: the app uses the shared packages.
FROM node:22-slim AS build
RUN npm install -g pnpm@12.31.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY mobile ./mobile
RUN pnpm install --frozen-lockfile --filter @pet-tracker/mobile...
ENV EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1
RUN pnpm --filter @pet-tracker/mobile exec expo export --platform web --output-dir /srv

FROM caddy:2
COPY infra/demo/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /srv /srv

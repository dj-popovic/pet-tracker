# Built from the repository root: the panel uses the shared packages.
FROM node:22-slim AS build
RUN npm install -g pnpm@12.31.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY panel ./panel
RUN pnpm install --frozen-lockfile --filter @pet-tracker/panel...
ARG VITE_GOOGLE_MAPS_KEY VITE_GOOGLE_MAPS_MAP_ID
RUN pnpm --filter @pet-tracker/panel build

FROM caddy:2
COPY infra/caddy/panel.Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/panel/dist /srv

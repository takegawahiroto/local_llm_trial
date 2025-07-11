FROM node:24-bookworm-slim AS node-base
RUN npm install -g pnpm@10.11.0

ARG UID=1000
ARG GID=1000

RUN groupadd -f -g $GID app
RUN if ! getent passwd $UID >/dev/null; then useradd -u $UID -g $GID -m app; fi

WORKDIR /app
RUN chown -R $UID:$GID /app
USER $UID:$GID

# ------------------------------------------------
FROM python:3.10-slim AS py-base
COPY --from=ghcr.io/astral-sh/uv:0.7 /uv /uvx /bin/
COPY --from=node-base /usr/local/bin /usr/local/bin
COPY --from=node-base /usr/local/lib/node_modules /usr/local/lib/node_modules

WORKDIR /app

ARG UID=1000
ARG GID=1000

RUN groupadd -f -g $GID appgroup
RUN if ! getent passwd $UID >/dev/null; then useradd -u $UID -g $GID -m app; fi

WORKDIR /app
RUN chown -R $UID:$GID /app
USER $UID:$GID

# ------------------------------------------------
FROM node-base AS api-builder

WORKDIR /build

COPY --chown=$UID:$GID api/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm,uid=$UID,gid=$GID \
  PNPM_HOME=/pnpm pnpm install --frozen-lockfile

COPY --chown=$UID:$GID api/full/. .
RUN pnpm turbo build

RUN pnpm deploy --filter=@repo/api --legacy --prod /app/apps/api
RUN cp -r ./apps/front/dist /app/apps/api/dist/front

# ------------------------------------------------
FROM node-base AS api

COPY --from=api-builder /app/apps/api /app/apps/api

WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]

# ------------------------------------------------
FROM py-base AS python-api

COPY --chown=$UID:$GID python-api/full/. .
RUN --mount=type=cache,id=uv,target=/uv-cache,uid=$UID,gid=$GID \
  cd apps/python-api && UV_CACHE_DIR=/uv-cache uv sync --locked

WORKDIR /app/apps/python-api
CMD ["bash", "run.sh"]

# ------------------------------------------------
FROM py-base AS document-parser

COPY --chown=$UID:$GID document-parser/full/. .
RUN --mount=type=cache,id=uv,target=/uv-cache,uid=$UID,gid=$GID \
  cd apps/document-parser && UV_CACHE_DIR=/uv-cache uv sync --locked

WORKDIR /app/apps/document-parser
CMD ["bash", "run.sh"]

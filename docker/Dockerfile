## NOTE:
## - ベース共通化のため、1ファイルで複数のイメージを定義
## - CDKでアセットハッシュを不必要に変化させないためturbo pruneはdocker外で実行し、コンテキストは out/<target> とする前提

FROM node:24-bookworm-slim AS node-base
RUN npm install -g pnpm@10.11.0
COPY --from=ghcr.io/astral-sh/uv:0.8 /uv /uvx /bin/

ARG UID=1000
ARG GID=1000

RUN groupadd -f -g $GID app
RUN if ! getent passwd $UID >/dev/null; then useradd -u $UID -g $GID -m app; fi

WORKDIR /app
RUN chown -R $UID:$GID /app
USER $UID:$GID

# ------------------------------------------------
FROM python:3.12-slim-bookworm AS py-base
COPY --from=ghcr.io/astral-sh/uv:0.8 /uv /uvx /bin/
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

# 一部コード生成でuvxを使っているため
COPY --from=ghcr.io/astral-sh/uv:0.8 /uv /uvx /bin/

WORKDIR /build
ENV PROJECT_ROOT=/build

COPY --chown=$UID:$GID json/ .

# @ags-sweパッケージの依存関係を解決するために、.npmrcが必要
# CDKやdockerコマンドでのビルド時に、id=npmrcとして、ホストの$HOME/.npmrcをマウントすること
RUN \
  --mount=type=secret,id=npmrc,target=/build/.npmrc,uid=$UID,gid=$GID \
  --mount=type=cache,id=pnpm,target=/pnpm,uid=$UID,gid=$GID \
  PNPM_HOME=/pnpm pnpm install --frozen-lockfile

COPY --chown=$UID:$GID full/. .
RUN pnpm turbo build --filter=@repo/api...

# '--legacy' は turborepoのバグ改修待ち, see: https://github.com/vercel/turborepo/issues/10584
RUN \
  --mount=type=secret,id=npmrc,target=/build/.npmrc,uid=$UID,gid=$GID \
  pnpm deploy --filter=@repo/api --legacy --prod /app/packages/api
RUN mv /build/packages/front/dist /app/packages/api/dist/front

# ------------------------------------------------
FROM node-base AS api
ENV PROJECT_ROOT=/app
ENV NODE_ENV=production

COPY --from=api-builder /app/packages/api /app/packages/api

WORKDIR /app/packages/api
CMD ["node", "dist/main.js"]

# ------------------------------------------------
FROM py-base AS python-api

COPY --chown=$UID:$GID full/. .
RUN --mount=type=cache,id=uv,target=/uv-cache,uid=$UID,gid=$GID \
  cd packages/python-api && UV_CACHE_DIR=/uv-cache uv sync --locked

WORKDIR /app/packages/python-api
CMD ["bash", "run.sh"]

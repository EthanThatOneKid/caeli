# Caeli on Andromeda. One machine, SQLite on a volume at /data.
# Trixie, because the Andromeda 0.2.0 binary needs glibc 2.39 or newer.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

ARG ANDROMEDA_VERSION=0.2.0
ARG ANDROMEDA_SHA256=84c7581e7408c5d101ac5a0afaec4192a36a3d4b20c76cc9b3f5953e2d5b745f

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL -o /usr/local/bin/andromeda \
    "https://github.com/tryandromeda/andromeda/releases/download/${ANDROMEDA_VERSION}/andromeda-linux-amd64" \
  && echo "${ANDROMEDA_SHA256}  /usr/local/bin/andromeda" | sha256sum -c - \
  && chmod +x /usr/local/bin/andromeda \
  && useradd --system --home /app caeli

WORKDIR /app
COPY andromeda.json server.tsx ./
COPY src ./src
COPY assets ./assets
COPY scripts/start.sh ./scripts/start.sh

ENV APP_ENV=production PORT=8080 DB_PATH=/data/caeli.sqlite ANDROMEDA_JOBS=1
EXPOSE 8080
CMD ["sh", "scripts/start.sh"]

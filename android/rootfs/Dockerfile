# Ubuntu 24.04 ARM64 root filesystem for the Android app: Python, Node.js, backend and built frontend.
# Built with scripts/build-rootfs.sh (docker export of this image = the rootfs tarball).
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv git ca-certificates curl xz-utils \
 && apt-get clean && rm -rf /var/lib/apt/lists/* /var/cache/apt/* /usr/share/man/* \
 && find /usr/share/doc -type f ! -name copyright -delete

# Node.js LTS (official build, SHA-256 checked) for the sandbox's Build profile: node/npm/npx.
ARG NODE_MAJOR=22
RUN set -e; base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"; \
    sums="$(curl -fsSL "$base/SHASUMS256.txt")"; \
    file="$(printf '%s\n' "$sums" | awk '$2 ~ /-linux-arm64\.tar\.xz$/ {print $2}')"; \
    curl -fsSLO "$base/$file"; \
    printf '%s\n' "$sums" | grep " $file\$" | sha256sum -c -; \
    tar -xJf "$file" -C /usr/local --strip-components=1 --no-same-owner; rm "$file"; \
    rm -rf /usr/local/include /usr/local/share/doc /usr/local/share/man /usr/local/CHANGELOG.md /usr/local/README.md; \
    node --version && npm --version

COPY backend/requirements.txt /opt/harness/backend/requirements.txt
RUN python3 -m venv /opt/harness/venv \
 && /opt/harness/venv/bin/pip install --no-cache-dir -r /opt/harness/backend/requirements.txt \
 && find /opt/harness/venv -name '__pycache__' -prune -exec rm -rf {} +

COPY backend/ /opt/harness/backend/
COPY frontend/build/ /opt/harness/frontend/
COPY android/rootfs/entry.sh /opt/harness/entry.sh
# Which build this is (shown in Settings → Sandbox → Diagnóstico).
ARG HARNESS_BUILD=dev
ARG HARNESS_SOURCE=
RUN echo "$HARNESS_BUILD" > /opt/harness/BUILD && echo "$HARNESS_SOURCE" > /opt/harness/SOURCE
RUN chmod 755 /opt/harness/entry.sh \
 && rm -rf /opt/harness/backend/tests /opt/harness/backend/.env /opt/harness/backend/data /opt/harness/backend/.venv

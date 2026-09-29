# Ubuntu 24.04 ARM64 root filesystem for the Android app: Python + backend + built frontend.
# Built with scripts/build-rootfs.sh (docker export of this image = the rootfs tarball).
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv git ca-certificates \
 && apt-get clean && rm -rf /var/lib/apt/lists/* /var/cache/apt/* /usr/share/man/* \
 && find /usr/share/doc -type f ! -name copyright -delete

COPY backend/requirements.txt /opt/harness/backend/requirements.txt
RUN python3 -m venv /opt/harness/venv \
 && /opt/harness/venv/bin/pip install --no-cache-dir -r /opt/harness/backend/requirements.txt \
 && find /opt/harness/venv -name '__pycache__' -prune -exec rm -rf {} +

COPY backend/ /opt/harness/backend/
COPY frontend/build/ /opt/harness/frontend/
COPY android/rootfs/entry.sh /opt/harness/entry.sh
RUN chmod 755 /opt/harness/entry.sh \
 && rm -rf /opt/harness/backend/tests /opt/harness/backend/.env /opt/harness/backend/data /opt/harness/backend/.venv

#!/bin/sh
# Applies pending migrations, then serves. With several instances, migrate once elsewhere (an
# init container, a release step) and start these with EASY_CMS_MIGRATE=false.
set -e
if [ "${EASY_CMS_MIGRATE:-true}" != "false" ]; then
  easy-cms migrate
fi
# Made to run behind a reverse proxy. Reachable without one, a client could claim any address in
# X-Forwarded-For: set EASY_CMS_TRUST_PROXY=false.
EASY_CMS_TRUST_PROXY="${EASY_CMS_TRUST_PROXY:-true}"
export EASY_CMS_TRUST_PROXY
exec easy-cms serve "$@"

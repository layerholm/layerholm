#!/usr/bin/env bash
# Old name: calls the general script with ddnss.de (other providers: bash layerholm/https-setup.sh)
exec bash "$(dirname "$0")/https-setup.sh" ddnss

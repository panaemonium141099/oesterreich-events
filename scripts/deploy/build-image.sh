#!/usr/bin/env bash
# Baut das App-Image dort, wo dieses Skript läuft (GitHub-Runner, deploy.yml),
# statt auf dem Server neben der Datenbank. Bis 2026-11 baute deploy.sh auf dem
# Hetzner-Server; während der Typprüfung liefen Abfragen der Nachtläufe in den
# Statement-Timeout und api.lasstreffen.at war zeitweise nicht erreichbar
# (MASTERPLAN §3.15).
#
# Aufruf: scripts/deploy/build-image.sh <env-datei> [image-tag]
#
# <env-datei> ist die Laufzeit-Env des Servers (/opt/app/.env.master). Sie
# liefert die NEXT_PUBLIC_*-Werte für das Client-Bundle (als Build-Args, die
# Namen stehen im Dockerfile) und die Schlüssel für das Vorrendern (als
# BuildKit-Secret, nur während `npm run build` eingeblendet). Das Skript gibt
# keinen Wert aus, nur Namen.
set -euo pipefail

env_file=${1:?Aufruf: build-image.sh <env-datei> [image-tag]}
tag=${2:-lasstreffen-app:latest}

[ -s "$env_file" ] || { echo "Build-Env fehlt oder ist leer: $env_file" >&2; exit 1; }

build_args=()
empty=()
while read -r name; do
  value=$(sed -n "s/^${name}=//p" "$env_file" | tail -n 1 | tr -d '\r')
  value=${value#[\"\']}
  value=${value%[\"\']}
  [ -n "$value" ] || empty+=("$name")
  build_args+=(--build-arg "${name}=${value}")
done < <(sed -n 's/^ARG \(NEXT_PUBLIC_[A-Z0-9_]*\).*/\1/p' Dockerfile | sort -u)

echo "Build-Args: $((${#build_args[@]} / 2)) aus dem Dockerfile, ohne Wert: ${empty[*]:-keiner}"

# Land der Seite (fn-31): je Land ein Image aus demselben Commit. Die Env des
# Servers gehört zu lasstreffen.at; für ein anderes Land entfällt deren
# NEXT_PUBLIC_SITE_URL, dann gilt die URL aus src/lib/site/ (mit der Adresse
# der anderen Seite bräche der Build ab).
site_country=${SITE_COUNTRY:-AT}
build_args+=(--build-arg "SITE_COUNTRY=${site_country}")
if [ "$site_country" != "AT" ]; then
  build_args+=(--build-arg "NEXT_PUBLIC_SITE_URL=")
  # AdSense ist für lasstreffen.at freigegeben, nicht für eine zweite Domain.
  build_args+=(--build-arg "NEXT_PUBLIC_ADS_ENABLED=")
fi
echo "Land der Seite: ${site_country}"

# Softwarestand (gekürzter Commit), damit jede Werbe-Messung ihrem Deploy
# zuzuordnen ist. Das spätere Build-Arg gewinnt gegen das leere aus der Env.
release=$(git rev-parse --short=9 HEAD 2>/dev/null || echo unbekannt)
build_args+=(--build-arg "NEXT_PUBLIC_RELEASE=${release}")
echo "Softwarestand: ${release}"

# --provenance=false: die Herkunftsangabe würde die Build-Args mitschreiben,
# und `docker save` soll ein einzelnes Image liefern, keinen Index.
docker buildx build \
  --provenance=false \
  --secret "id=buildenv,src=${env_file}" \
  "${build_args[@]}" \
  --tag "$tag" \
  --load \
  .

# Die Env-Datei darf nur während des Builds sichtbar sein, nie im Image.
files=$(docker run --rm --entrypoint sh "$tag" -c 'ls -A /app')
if grep -q '\.local$' <<<"$files"; then
  echo "Im Image liegt eine .local-Env-Datei, Abbruch." >&2
  exit 1
fi

docker image inspect "$tag" --format 'Image {{index .RepoTags 0}}: {{.Size}} Bytes'

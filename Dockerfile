# ─── Stage 1: Install production dependencies ────────────────────────────────
FROM node:22-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --only=production

# ─── Stage 2: Build ───────────────────────────────────────────────────────────
FROM node:22-slim AS builder
WORKDIR /app

# Build-time public env vars (baked into the client bundle)
# Land der Seite (fn-31): je Land ein Image, Standard Österreich.
ARG SITE_COUNTRY=AT
ARG NEXT_PUBLIC_MAPBOX_TOKEN
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_SPOTIFY_CLIENT_ID
ARG NEXT_PUBLIC_ADSENSE_CLIENT_ID
ARG NEXT_PUBLIC_ADS_ENABLED
ARG NEXT_PUBLIC_ADSENSE_SLOT_EVENT
ARG NEXT_PUBLIC_ADSENSE_SLOT_BLOG
ARG NEXT_PUBLIC_ADSENSE_SLOT_ACTIVITY
ARG NEXT_PUBLIC_ADSENSE_SLOT_OVERVIEW
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_SPOTIFY_CLIENT_ID
ARG NEXT_PUBLIC_ADSENSE_CLIENT_ID

ENV SITE_COUNTRY=$SITE_COUNTRY
ENV NEXT_PUBLIC_MAPBOX_TOKEN=$NEXT_PUBLIC_MAPBOX_TOKEN
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV NEXT_PUBLIC_SPOTIFY_CLIENT_ID=$NEXT_PUBLIC_SPOTIFY_CLIENT_ID
ENV NEXT_PUBLIC_ADSENSE_CLIENT_ID=$NEXT_PUBLIC_ADSENSE_CLIENT_ID
ENV NEXT_PUBLIC_ADS_ENABLED=$NEXT_PUBLIC_ADS_ENABLED
ENV NEXT_PUBLIC_ADSENSE_SLOT_EVENT=$NEXT_PUBLIC_ADSENSE_SLOT_EVENT
ENV NEXT_PUBLIC_ADSENSE_SLOT_BLOG=$NEXT_PUBLIC_ADSENSE_SLOT_BLOG
ENV NEXT_PUBLIC_ADSENSE_SLOT_ACTIVITY=$NEXT_PUBLIC_ADSENSE_SLOT_ACTIVITY
ENV NEXT_PUBLIC_ADSENSE_SLOT_OVERVIEW=$NEXT_PUBLIC_ADSENSE_SLOT_OVERVIEW
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY
ENV NEXT_PUBLIC_SPOTIFY_CLIENT_ID=$NEXT_PUBLIC_SPOTIFY_CLIENT_ID
ENV NEXT_PUBLIC_ADSENSE_CLIENT_ID=$NEXT_PUBLIC_ADSENSE_CLIENT_ID

COPY package.json package-lock.json ./
RUN npm ci

# Install sharp explicitly — Next.js standalone file tracer misses it and
# image optimisation fails silently at runtime without it
RUN npm install sharp

COPY . .

# Die Server-Env (Schlüssel für das Vorrendern) gilt nur für diesen Schritt:
# der GitHub-Runner reicht sie als BuildKit-Secret `buildenv` herein
# (scripts/deploy/build-image.sh), im Image und in seinen Schichten bleibt
# nichts davon. Ohne Secret gilt, was im Build-Kontext liegt.
#
# Softwarestand für Werbe-Telemetrie und Tagessummen (docs/ADS.md). Steht erst
# hier, damit ein neuer Commit nicht den npm-Cache darüber verwirft.
ARG NEXT_PUBLIC_RELEASE
ENV NEXT_PUBLIC_RELEASE=$NEXT_PUBLIC_RELEASE
RUN --mount=type=secret,id=buildenv,target=/app/.env.production.local npm run build

# ─── Stage 3: Production runner ───────────────────────────────────────────────
FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Non-root user for security
USER node

# Copy standalone server, static assets, and public directory
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

EXPOSE 3000

# Standalone mode: start via node server.js, NOT `next start`
CMD ["node", "server.js"]

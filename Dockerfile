# ==============================================================================
# Multi-stage Dockerfile — SIM Aset PT Bank Aceh Syariah (Next.js Standalone)
# Build image ini di laptop / CI (JANGAN build di server Intel Celeron RAM 1.8 GiB):
#   docker build --platform linux/amd64 -t sim-aset-bank-aceh:latest .
# ==============================================================================

FROM oven/bun:1-debian AS builder
WORKDIR /app

# Install dependencies with frozen lockfile on Linux glibc (pulls Linux native sharp & Prisma engines)
COPY package.json bun.lock ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile
RUN bun run db:generate

# Copy application source and compile standalone production bundle
COPY next.config.ts tsconfig.json postcss.config.mjs ./
COPY src ./src
COPY scripts ./scripts

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN bun run build

# Verify Linux native sharp binary loads cleanly during image build
RUN bun -e "import sharp from 'sharp'; console.log('sharp ok:', sharp.versions);"

# ==============================================================================
# Minimal Runtime Image (Debian slim + Node 22 + Next.js standalone + native sharp)
# ==============================================================================
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV UPLOAD_DIR=/app/storage/asset-photos
# Batas heap V8 agar aman pada server RAM ~1.8 GiB
ENV NODE_OPTIONS="--max-old-space-size=512"

# OpenSSL diperlukan Prisma engine pada Debian slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Non-root user untuk runtime aplikasi
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs nextjs

# Salin output standalone Next.js
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Pastikan sharp & native bindings (@img/sharp-linux-*) tersedia bagi runtime standalone
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/sharp ./node_modules/sharp
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@img ./node_modules/@img

# Direktori privat untuk foto aset (wajib di-mount ke volume/host persisten saat produksi)
RUN mkdir -p /app/storage/asset-photos \
  && chown -R nextjs:nodejs /app/storage

# Verifikasi sharp berjalan di runtime Node Linux sebelum image dipublikasikan
RUN node -e "const sharp = require('sharp'); console.log('runtime sharp ok:', sharp.versions);"

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r => process.exit(r.status < 500 ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]

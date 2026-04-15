# ── Stage 1: Build React frontend ─────────────────────────────────────────
FROM node:18-alpine AS frontend-build
WORKDIR /app/frontend

# Install deps first (cached layer)
COPY frontend/package*.json ./
RUN npm ci --prefer-offline

# Copy source and build
# frontend/.env (VITE_FIREBASE_* vars) must be populated before running deploy
COPY frontend/ ./
RUN npm run build

# ── Stage 2: Production Node.js server ────────────────────────────────────
FROM node:18-alpine AS production
WORKDIR /app

# Install backend deps (production only — no devDependencies)
COPY package*.json ./
RUN npm ci --omit=dev --prefer-offline

# Copy server source
COPY src/ ./src/

# Copy built frontend from stage 1 into ./public/
# src/index.js serves this directory for all non-API routes
COPY --from=frontend-build /app/frontend/dist ./public

ENV NODE_ENV=production
# Cloud Run injects PORT=8080; this is the fallback for local testing
ENV PORT=8080
EXPOSE 8080

CMD ["node", "src/index.js"]

#!/usr/bin/env bash
# deploy.sh — Deploy Google Home Reddit Summarization Agent to Cloud Run
#
# Prerequisites:
#   1. gcloud CLI installed and authenticated  (gcloud auth login)
#   2. frontend/.env filled in with VITE_FIREBASE_* values
#   3. Root .env filled in with EMAIL_FROM and EMAIL_PASSWORD
#
# Usage:
#   chmod +x deploy.sh
#   ./deploy.sh

set -euo pipefail

PROJECT_ID="radhikamultimodal"
SERVICE_NAME="googlehome-insights"
REGION="us-central1"

# ── Load secrets from root .env ────────────────────────────────────────────
if [ ! -f ".env" ]; then
  echo "ERROR: .env not found. Fill in EMAIL_FROM and EMAIL_PASSWORD first."
  exit 1
fi
# source .env — bash handles KEY="value" quoting and skips comment lines natively
set -a
# shellcheck disable=SC1091
. .env
set +a

: "${ANTHROPIC_API_KEY:?ANTHROPIC_API_KEY missing from .env}"
: "${EMAIL_FROM:?EMAIL_FROM missing from .env}"
: "${EMAIL_PASSWORD:?EMAIL_PASSWORD missing from .env}"

echo ""
echo "=== Deploying to project: ${PROJECT_ID} ==="
echo ""

# ── 1. Set active project ──────────────────────────────────────────────────
gcloud config set project "${PROJECT_ID}"

# ── 2. Enable required APIs ────────────────────────────────────────────────
echo "Enabling Cloud APIs..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com \
  artifactregistry.googleapis.com \
  --project="${PROJECT_ID}"

# ── 3. Create / update secrets in Secret Manager ──────────────────────────
echo ""
echo "Storing secrets in Secret Manager..."

upsert_secret() {
  local name="$1"
  local value="$2"
  if gcloud secrets describe "${name}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    printf '%s' "${value}" \
      | gcloud secrets versions add "${name}" --data-file=- --project="${PROJECT_ID}"
    echo "  Updated secret: ${name}"
  else
    printf '%s' "${value}" \
      | gcloud secrets create "${name}" --data-file=- --project="${PROJECT_ID}"
    echo "  Created secret: ${name}"
  fi
}

upsert_secret "anthropic-api-key"  "${ANTHROPIC_API_KEY}"
upsert_secret "email-from"         "${EMAIL_FROM}"
upsert_secret "email-password"     "${EMAIL_PASSWORD}"

# ── 4. Grant Cloud Run service account access to secrets ──────────────────
echo ""
echo "Granting secret access to Cloud Run service account..."

PROJECT_NUMBER=$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')
CR_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

for secret in anthropic-api-key email-from email-password; do
  gcloud secrets add-iam-policy-binding "${secret}" \
    --member="serviceAccount:${CR_SA}" \
    --role="roles/secretmanager.secretAccessor" \
    --project="${PROJECT_ID}" \
    --quiet
done
echo "  Access granted to ${CR_SA}"

# ── 5. Deploy to Cloud Run ─────────────────────────────────────────────────
echo ""
echo "Building image and deploying to Cloud Run..."
echo "(This uses Cloud Build — takes 3-5 minutes on first deploy)"
echo ""

gcloud run deploy "${SERVICE_NAME}" \
  --source . \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --set-secrets="ANTHROPIC_API_KEY=anthropic-api-key:latest,EMAIL_FROM=email-from:latest,EMAIL_PASSWORD=email-password:latest" \
  --memory 1Gi \
  --cpu 1 \
  --timeout 120 \
  --min-instances 0 \
  --max-instances 10 \
  --port 8080

# ── 6. Print service URL ───────────────────────────────────────────────────
echo ""
SERVICE_URL=$(gcloud run services describe "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format='value(status.url)')

echo "================================================================"
echo "  Deployed successfully!"
echo "  URL: ${SERVICE_URL}"
echo "================================================================"
echo ""
echo "Test the API:"
echo "  curl ${SERVICE_URL}/api/summaries?limit=1"

#!/usr/bin/env bash
# Netlify: preskoči build kad commit mijenja samo dokumentaciju ili testove.
# Izlaz 0 = build se preskače (ne troši kredite), svaki drugi izlaz = build se radi.
#
# Uvijek se gradi: build pokrenut hookom, prvi build i build bez spremljenog prethodnog
# commita (npr. "Clear cache and deploy project" nakon promjene varijabli).
set -u

if [ -n "${INCOMING_HOOK_URL:-}" ] || [ -z "${CACHED_COMMIT_REF:-}" ] || [ "${CACHED_COMMIT_REF}" = "${COMMIT_REF:-}" ]; then
  echo "Build se radi: pokrenut ručno, hookom ili nema prethodnog builda."
  exit 1
fi

if git diff --quiet "$CACHED_COMMIT_REF" "$COMMIT_REF" -- . \
  ':(exclude)*.md' \
  ':(exclude)tocnost/' \
  ':(exclude)e2e/' \
  ':(exclude)tests/' \
  ':(exclude).github/' \
  ':(exclude)playwright.config.ts' \
  ':(exclude).env.example' \
  ':(exclude)scripts/tocnost.ts' \
  ':(exclude)scripts/smoke.ts' \
  ':(exclude)scripts/send-test-mail.ts'; then
  echo "Promijenjeni su samo dokumentacija ili testovi: build se preskače."
  exit 0
fi

echo "Promijenjen je kod: build se radi."
exit 1

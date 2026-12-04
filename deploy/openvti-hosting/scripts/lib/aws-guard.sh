#!/usr/bin/env bash
# aws-guard.sh — preflight for every script here that calls AWS (same approach as company-os's
# scripts/lib/aws-guard.sh, copied rather than referenced across repos).
#
# Source it, then call `aws_guard`:
#   SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
#   source "$SCRIPT_DIR/lib/aws-guard.sh"
#   aws_guard
#
# Silently targeting the wrong account is worse than failing, because the output still looks like
# information. Gates:
#   1. AWS_PROFILE must be set explicitly and equal EXPECTED_PROFILE (no silent 'default' fallback).
#   2. The credentials must resolve to EXPECTED_ACCOUNT.
#   3. The region is pinned to us-east-1 (CloudFront certificates live there).

: "${RED:=\033[0;31m}"; : "${NC:=\033[0m}"

EXPECTED_PROFILE="company-os"
EXPECTED_ACCOUNT="148221445084"
EXPECTED_REGION="us-east-1"

aws_guard() {
  if [ "${AWS_PROFILE:-}" != "$EXPECTED_PROFILE" ]; then
    echo -e "${RED}✗ AWS_PROFILE must be explicitly set to '$EXPECTED_PROFILE' (currently: ${AWS_PROFILE:-<unset>}).${NC}" >&2
    echo "    export AWS_PROFILE=$EXPECTED_PROFILE" >&2
    exit 1
  fi
  export AWS_DEFAULT_REGION="$EXPECTED_REGION" AWS_REGION="$EXPECTED_REGION"

  local account
  account=$(aws sts get-caller-identity --query Account --output text 2>/dev/null) || {
    echo -e "${RED}✗ AWS credentials are not usable. Check: aws sts get-caller-identity${NC}" >&2
    exit 1
  }
  if [ "$account" != "$EXPECTED_ACCOUNT" ]; then
    echo -e "${RED}✗ Account mismatch: credentials are for $account, expected $EXPECTED_ACCOUNT.${NC}" >&2
    exit 1
  fi
  echo "aws_guard ok: profile=$AWS_PROFILE account=$account region=$EXPECTED_REGION"
}

#!/usr/bin/env bash
# Guarded deploy for the OpenVTI Client web properties (openvti.tessero.network). Never run `cdk deploy` directly.
#
#   scripts/deploy.sh synth                                        # no AWS: config guard + synth of all phases
#   AWS_PROFILE=company-os scripts/deploy.sh zone                  # phase 1: hosted zone + bucket
#   AWS_PROFILE=company-os scripts/deploy.sh zone-ns               # nameservers + the exact tessero-website record
#   AWS_PROFILE=company-os scripts/deploy.sh delegation-check      # public NS == zone NS? (read-only)
#   AWS_PROFILE=company-os scripts/deploy.sh cert                  # phase 2: SAN certificate (needs the delegation)
#   AWS_PROFILE=company-os scripts/deploy.sh distribution <ARN>    # phase 3: CloudFront + ALIAS records
#   AWS_PROFILE=company-os scripts/deploy.sh upload                # build site, sync, invalidate
#   AWS_PROFILE=company-os scripts/deploy.sh status                # outputs + cert status (read-only)
#
# Every command that changes AWS asks for an explicit typed confirmation first.
# `synth` and `distribution`/`upload` refuse while config/hosting-config.json has TODO_USER_SUPPLIED values.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=lib/aws-guard.sh
source "$SCRIPT_DIR/lib/aws-guard.sh"

STACK="OpenVtiHosting"
ZONE="openvti.tessero.network"
PARENT="tessero.network"
cd "$ROOT_DIR"

usage() { sed -n '2,12p' "${BASH_SOURCE[0]}" >&2; exit 2; }

confirm() {
  echo
  echo "About to: $1"
  read -r -p "Type 'deploy' to continue: " answer
  [ "$answer" = "deploy" ] || { echo "Aborted." >&2; exit 1; }
}

config_guard() { npx tsx scripts/check-config.ts; }

stack_output() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}

cdk_synth() { npx cdk synth "$STACK" --exclusively -q --no-notices "$@" >/dev/null && echo "synth ok ($*)"; }

zone_id() {
  aws route53 list-hosted-zones-by-name --dns-name "$ZONE." --max-items 1 \
    --query "HostedZones[?Name=='$ZONE.'].Id | [0]" --output text | sed 's#/hostedzone/##'
}

zone_ns() { # sorted, trailing dot kept off
  aws route53 get-hosted-zone --id "$(zone_id)" --query 'DelegationSet.NameServers' --output text | tr '\t' '\n' | sort
}

public_ns() { dig +short NS "$ZONE" | sed 's/\.$//' | tr 'A-Z' 'a-z' | sort; }

require_delegation() {
  [ "$(public_ns)" = "$(zone_ns | tr 'A-Z' 'a-z')" ] || {
    echo "Public NS for $ZONE is not the zone's set yet (the 'openvti' NS record in tessero-website is not live/propagated)." >&2
    echo "The certificate would hang in PENDING_VALIDATION. Stopping. If only the local resolver is stale:" >&2
    echo "  dig() { command dig @1.1.1.1 \"\$@\"; }; export -f dig" >&2
    exit 1; }
}

require_cert() { # <arn>
  [[ "$1" =~ ^arn:aws:acm:us-east-1:${EXPECTED_ACCOUNT}:certificate/[0-9a-f-]+$ ]] || usage
  local status; status="$(aws acm describe-certificate --certificate-arn "$1" --query Certificate.Status --output text)"
  [ "$status" = "ISSUED" ] || { echo "Certificate status is $status, not ISSUED. Stopping." >&2; exit 1; }
}

CMD="${1:-}"; shift || true

case "$CMD" in
  synth)
    # No AWS access needed (explicit env, no lookups). The config guard fails while placeholders remain.
    config_guard
    # Offline on purpose: no credentials are read, so the account comes from the stack's pinned default.
    export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_EC2_METADATA_DISABLED=true
    unset AWS_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN CDK_DEFAULT_ACCOUNT
    FAKE="arn:aws:acm:us-east-1:148221445084:certificate/00000000-0000-0000-0000-000000000000"
    cdk_synth
    cdk_synth -c createCertificate=true
    cdk_synth -c createCertificate=true -c "certificateArn=$FAKE"
    exit 0
    ;;
  "") usage ;;
esac

# Content stages need real association values; fail before any AWS call.
case "$CMD" in distribution|upload) config_guard ;; esac

aws_guard

case "$CMD" in
  zone)
    cdk_synth
    confirm "deploy $STACK phase 1 (public hosted zone $ZONE, RETAIN, + private S3 bucket) to account $EXPECTED_ACCOUNT"
    npx cdk deploy "$STACK" --exclusively --require-approval never
    echo "Next: scripts/deploy.sh zone-ns, then add the NS record in tessero-website (README, step 3)."
    ;;
  zone-ns)
    mapfile -t NS < <(zone_ns)
    echo "Route 53 nameservers for $ZONE:"
    printf '  %s\n' "${NS[@]}"
    echo
    echo "tessero-website/infra/lib/dns-records.ts, append to COPIED_RECORDS:"
    echo "  {"
    echo "    id: 'Copied29',"
    echo "    type: 'NS',"
    echo "    name: 'openvti',"
    echo "    values: ["
    for n in "${NS[@]}"; do echo "      '$n.',"; done
    echo "    ],"
    echo "  },"
    ;;
  delegation-check)
    echo "zone NS:   $(zone_ns | tr '\n' ' ')"
    echo "public NS: $(public_ns | tr '\n' ' ')"
    require_delegation && echo "delegation live"
    ;;
  cert)
    # The CloudFormation create WAITS (up to ~72h) for DNS validation; it can only succeed once the delegation is live.
    require_delegation
    cdk_synth -c createCertificate=true
    confirm "deploy $STACK phase 2 (SAN ACM cert: $ZONE, invite.$ZONE, witness.$ZONE; validated through the zone)"
    npx cdk deploy "$STACK" --exclusively --require-approval never -c createCertificate=true
    echo "CertificateArn: $(stack_output CertificateArn)"
    ;;
  distribution)
    CERT_ARN="${1:-}"; require_cert "$CERT_ARN"
    cdk_synth -c createCertificate=true -c "certificateArn=$CERT_ARN"
    confirm "deploy $STACK phase 3 (CloudFront for $ZONE + invite. + witness., cert $CERT_ARN, ALIAS A/AAAA records)"
    npx cdk deploy "$STACK" --exclusively --require-approval never -c createCertificate=true -c "certificateArn=$CERT_ARN"
    echo "Next: scripts/deploy.sh upload"
    ;;
  upload)
    BUCKET="$(stack_output BucketName)"
    [ -n "$BUCKET" ] && [ "$BUCKET" != "None" ] || { echo "Stack $STACK has no BucketName output." >&2; exit 1; }
    DIST_ID="$(stack_output DistributionId)"
    [ -n "$DIST_ID" ] && [ "$DIST_ID" != "None" ] || { echo "No DistributionId output: phase 3 is not deployed." >&2; exit 1; }
    SITE="$ROOT_DIR/build/site"
    npx tsx scripts/build-site.ts "$SITE"
    confirm "sync $SITE (apex/, invite/, witness/, _errors/) to s3://$BUCKET and invalidate distribution $DIST_ID"
    # Everything that is neither HTML nor .well-known: content type guessed from the extension.
    aws s3 sync "$SITE" "s3://$BUCKET" --exclude "*.html" --exclude "*/.well-known/*" \
      --cache-control "public, max-age=86400"
    aws s3 sync "$SITE" "s3://$BUCKET" --exclude "*" --include "*.html" \
      --content-type "text/html; charset=utf-8" --cache-control "max-age=0,must-revalidate"
    # App-association files: explicit application/json (the AASA has no extension), short cache.
    (cd "$SITE" && find . -path '*/.well-known/*' -type f -print) | while read -r f; do
      aws s3 cp "$SITE/$f" "s3://$BUCKET/${f#./}" --content-type "application/json" \
        --cache-control "public, max-age=300" --no-progress
    done
    aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*" \
      --query 'Invalidation.[Id,Status]' --output text
    echo "Verify: see README 'Verification'."
    ;;
  status)
    aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].[StackStatus,Outputs[].[OutputKey,OutputValue]]' --output json
    ;;
  *) usage ;;
esac

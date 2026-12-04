# OpenVTI Client web hosting (openvti.tessero.network)

CDK (TypeScript) app, one stack `OpenVtiHosting`, account 148221445084, us-east-1. It hosts the OpenVTI Client
web properties on a Route 53 zone delegated from `tessero.network`:

| Host | Serves | Source |
|------|--------|--------|
| `openvti.tessero.network` | minimal landing page, `/help`, `/privacy` (placeholders to replace) | `site/apex/` |
| `invite.openvti.tessero.network` | `/invite` page + app association files | `app/universal-link-site/` |
| `witness.openvti.tessero.network` | `/connect` page + app association files | `app/witness-link-site/` |

Resources: public hosted zone `openvti.tessero.network` (RETAIN), one DNS-validated SAN ACM certificate for the three
hosts (RETAIN), a private versioned S3 bucket (RETAIN, Origin Access Control), one CloudFront distribution with a
security-headers policy, ALIAS A/AAAA records for the three hosts. One bucket, three key prefixes (`apex/`, `invite/`,
`witness/`, plus `_errors/404.html`); a viewer-request CloudFront Function maps Host -> prefix and `/x` -> `/x/index.html`.
It never redirects, so `/.well-known/apple-app-site-association` is a plain 200.

Nothing is deployed by writing or testing this code. Deploy only through `scripts/deploy.sh` (account guard,
typed `deploy` confirmation). Never run `cdk deploy` directly. DNS changes in this zone are made in code only.
The scheme for the app is `openvti://`.

## Status

Written and tested, NOT deployed. Blocked on the items in "What you must supply" for the content stages
(`distribution`, `upload`); the zone, delegation and certificate stages do not need them.

## Phases

| Phase | Command | Creates |
|-------|---------|---------|
| 1 | `scripts/deploy.sh zone` | hosted zone (RETAIN) + private bucket. Inert until delegated |
| (parent) | edit tessero-website | NS record `openvti` in the `tessero.network` zone (below) |
| 2 | `scripts/deploy.sh cert` | SAN certificate, validated through the child zone. Refuses until public NS == zone NS |
| 3 | `scripts/deploy.sh distribution <CertificateArn>` | CloudFront, aliases, ALIAS A/AAAA. Needs a complete config |
| 4 | `scripts/deploy.sh upload` | build site, sync to S3, invalidate. Needs a complete config |

Always pass earlier phases' context (the script does). The certificate stays in the template in phase 3.

## What you must supply

Edit `config/hosting-config.json` (single source for both association files). Every `TODO_USER_SUPPLIED` must go;
`scripts/deploy.sh synth`, `distribution` and `upload` (and `npm run check-config`) fail while any remains or a value
is malformed.

| Field | Meaning | Existing value in the old app (for reference only; not copied) |
|-------|---------|-----------------|
| `apple.teamId` | 10-char Apple Developer Team ID | `947XHQ9DVC` (Xcode `DEVELOPMENT_TEAM`) |
| `apple.bundleId` | iOS bundle id | `asml.bkc.harvard.wallet` |
| `android.applicationId` | Android `applicationId` | `asml.bkc.harvard.wallet` |
| `android.sha256CertFingerprints` | SHA-256 of each signing cert Android may verify with (uppercase, colon separated). Play App Signing key (Play Console > App integrity) and the upload/debug keys you want to deep-link from | three fingerprints in `app/universal-link-site/.well-known/assetlinks.json` |

Also needed from you:
- the four nameservers go into tessero-website (step 3) and you merge/deploy that repo;
- final `/help` and `/privacy` content (`site/apex/`), and an og-image/favicon if wanted (`/favicon.png` is referenced by the
  link pages but does not exist in the source dirs; a missing file returns the 404 page);
- the other agent's rebrand of `app/universal-link-site/` and `app/witness-link-site/`: pages must reference the new
  hosts. `upload` refuses while any page still mentions `asml.berkmancenter.org`.
- `paths` in the config: `invite` claims `/invite*`, `witness` claims `/connect*`. The old file also claimed `/i/*`
  (short links served by `deploy/openvti-client-links`); that is a different service, so it is NOT included. Add it only if
  short links will be served from `invite.openvti.tessero.network` (they would need hosting there).
- AWS profile `company-os` (the script refuses any other profile or account).

## Deploy order

Heavy-operation rules (shared machine): check `free -h`, `uptime` vs `nproc`, `vartmp-tidy check`; run installs/tests
under `nice -n 10`, `umask 002`.

```bash
cd deploy/openvti-hosting && nice -n 10 npm ci
nice -n 10 npm test && npm run build
export AWS_PROFILE=company-os
scripts/deploy.sh synth                 # offline (no credentials); fails while config has placeholders
```

1. **Zone first.** `scripts/deploy.sh zone` (type `deploy`). Creates the zone and the bucket. No traffic is affected.
2. `scripts/deploy.sh zone-ns` prints the four nameservers and the exact TypeScript to paste.
3. **Delegation, in tessero-website** (separate repo, `infra/`):
   - `infra/lib/dns-records.ts`: append to `COPIED_RECORDS` (after `Copied28`) and change the "Next free id" comment to `Copied30`:
     ```ts
     {
       id: 'Copied29',
       type: 'NS',
       name: 'openvti',
       values: [
         'ns-XXXX.awsdns-XX.org.',    // the four values from `zone-ns`, each with a trailing dot
         'ns-XXXX.awsdns-XX.co.uk.',
         'ns-XXX.awsdns-XX.com.',
         'ns-XXX.awsdns-XX.net.',
       ],
     },
     ```
   - Guard tests in `infra/test/`:
     - `dns-record-ids.test.ts`, test "gives every new record a fresh id": the expected list becomes
       `['MX bounce.dev', 'NS matrix', 'NS openvti', 'TXT bounce.dev']` (Copied29 > 25 already holds).
       Add a delegation test mirroring "matrix delegation": exactly one record at or below `openvti`
       (`Copied29 NS openvti`), four values matching `/^ns-\d+\.awsdns-\d+\.[a-z.]+\.$/`.
     - `website-stack.test.ts`, "has exactly one real NS entry": expected names `['matrix', 'openvti']` and the
       NS RecordSet count `2` (two lines in that test).
     - The tessero-website README says Copied29 is the id for the matrix rollback; change that sentence to `Copied30`.
   - Deploy tessero-website through its own `scripts/deploy.sh` (its current stage, `apex <cert> <apexcert>`).
   - Do not add any record at or below `openvti` in the parent zone; it would be hidden by the delegation.
4. `scripts/deploy.sh delegation-check` until it says `delegation live` (public NS equals zone NS; may take up to the NS TTL).
   If only your local resolver is stale: `dig() { command dig @1.1.1.1 "$@"; }; export -f dig`.
5. **Certificate.** `scripts/deploy.sh cert`. The CloudFormation create waits for validation (minutes once delegated;
   hangs up to ~72h if the delegation is missing, and then fails and rolls back). Note `CertificateArn` from the output.
6. Fill `config/hosting-config.json`; `scripts/deploy.sh synth` must now print `synth ok`.
7. `scripts/deploy.sh distribution <CertificateArn>`.
8. `scripts/deploy.sh upload` (re-run after every content change). Changing the inline `<script>` in a link page changes
   its CSP hash: redeploy `distribution` before `upload`.

## Verification

```bash
dig +short NS openvti.tessero.network                      # the zone's four nameservers
for h in openvti invite.openvti witness.openvti; do dig +short A $h.tessero.network; done
curl -sI https://openvti.tessero.network/ | head -5        # 200
curl -s -o /dev/null -w '%{http_code}\n' https://openvti.tessero.network/help https://openvti.tessero.network/privacy
for h in invite witness; do
  curl -s -o /dev/null -w "$h aasa: %{http_code} %{content_type} redirects=%{num_redirects}\n" \
    https://$h.openvti.tessero.network/.well-known/apple-app-site-association
  curl -s -o /dev/null -w "$h assetlinks: %{http_code} %{content_type}\n" https://$h.openvti.tessero.network/.well-known/assetlinks.json
  curl -s https://$h.openvti.tessero.network/.well-known/apple-app-site-association | python3 -m json.tool
done
curl -s -o /dev/null -w '%{http_code}\n' https://invite.openvti.tessero.network/invite   # 200
curl -s -o /dev/null -w '%{http_code}\n' https://witness.openvti.tessero.network/connect # 200
curl -s -o /dev/null -w '%{http_code}\n' https://openvti.tessero.network/nope            # 404
curl -sI http://invite.openvti.tessero.network/ | head -3  # 301 to https (HTTP only; https is never redirected)
# Third-party checks (after deploy):
curl -s https://app-site-association.cdn-apple.com/a/v1/invite.openvti.tessero.network
curl -s 'https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://invite.openvti.tessero.network&relation=delegate_permission/common.handle_all_urls'
```
Expect `application/json` for AASA and assetlinks. Apple caches the AASA on its CDN; allow time after changes.

## Rollback

- Bad content: bucket is versioned. Re-upload the previous commit's files with `upload`, or copy back an older object
  version (`aws s3api list-object-versions`), then invalidate.
- Bad distribution change: redeploy the previous commit's phase. To take sites offline quickly, redeploy phase 2
  (`cert` only; drops the distribution and the ALIAS records, keeps zone, certificate and bucket).
- Delegation: removing the NS from tessero-website takes the whole subdomain (and certificate renewal) offline. Never
  delete the child zone; it is RETAIN and recreating it changes the nameservers. If the zone ever must be rebuilt, update
  the NS record (same id `Copied29`, new values) in the same change.
- Failed phase 2 (cert never validated): CloudFormation rolls back; delete the failed certificate in ACM if one is left,
  confirm `delegation-check`, retry `cert`.

## Design notes

- Unknown `Host` (e.g. the raw `*.cloudfront.net` name) gets a 404 from the function.
- CSP: scripts allowed only by sha256 of the inline `<script>` blocks in the source pages (computed at synth); no
  `'unsafe-inline'` for scripts. `img-src` allows the Apple and Google store badges the pages hot-link.
- Caching: HTML `max-age=0,must-revalidate`; other assets 1 day; association files 5 minutes.
- Bucket sync does not delete removed files; remove stale keys by hand (the bucket is versioned).
- No GitHub deploy role (the reference stack has one); add later if CI will upload.

## Tests

`npm test` (vitest): config guard and rendering, CloudFront Function behaviour (including AASA with no redirect), site
build (placeholder and stale-host refusal), stack assertions (RETAIN, pinned logical ids, OAC, aliases, records, headers),
and the `deploy.sh synth` guard failing while a placeholder remains. No AWS access is needed.

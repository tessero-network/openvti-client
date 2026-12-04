import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import { ACCOUNT_ID, HOSTS, ZONE_NAME } from './config';
import { inlineScriptHashes } from './inline-scripts';
import { REWRITE_FUNCTION_CODE } from './rewrite-function';
import { ERROR_PAGE_PATH, SITE_SOURCES } from './site-paths';

export { ACCOUNT_ID, REGION } from './config';
const ACM_ARN_RE = /^arn:aws:acm:us-east-1:\d{12}:certificate\/[0-9a-f-]+$/;

/** Logical IDs are pinned (overrideLogicalId) so refactors can never replace a retained resource. */
export const LOGICAL_IDS = {
  zone: 'OpenVtiZone',
  certificate: 'OpenVtiCertificate',
  bucket: 'OpenVtiSiteBucket',
  distribution: 'OpenVtiDistribution',
} as const;

export interface OpenVtiHostingStackProps extends cdk.StackProps {
  /**
   * Phase 2 (`-c createCertificate=true`): adds the SAN certificate (apex + invite + witness), validated
   * through the zone. The create WAITS until the NS delegation exists in tessero-website.
   */
  createCertificate?: boolean;
  /**
   * Phase 3 (`-c certificateArn=<ISSUED cert>`): adds the distribution, aliases and ALIAS records. Implies the
   * certificate stays in the template (never drop it: RETAIN, but the distribution would lose its cert).
   */
  certificateArn?: string;
  /** Test seam: directories scanned for inline <script> blocks (CSP hashes). Default: the real site sources. */
  scriptSourceDirs?: string[];
}

export function contentSecurityPolicy(scriptHashes: string[]): string {
  return [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // Store badges on the invite/witness pages are hot-linked from Apple and Google.
    "img-src 'self' data: https://developer.apple.com https://play.google.com",
    `script-src ${scriptHashes.length ? scriptHashes.join(' ') : "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * OpenVtiHosting: hosted zone `openvti.tessero.network` (delegated from tessero-website's tessero.network zone by
 * an NS record added there by hand-reviewed code), one SAN certificate, a private versioned bucket and (phase 3) a
 * CloudFront distribution serving three hosts from one bucket. Phases: zone+bucket -> +certificate -> +distribution.
 * Always pass the earlier phases' context too; dropping one removes its resources (zone, cert and bucket are RETAIN).
 */
export class OpenVtiHostingStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: OpenVtiHostingStackProps = {}) {
    super(scope, id, props);

    const arn = props.certificateArn;
    if (arn !== undefined) {
      if (!ACM_ARN_RE.test(arn)) throw new Error(`certificateArn must be a us-east-1 ACM certificate ARN, got: ${arn}`);
      if (this.account !== cdk.Aws.ACCOUNT_ID && !arn.includes(`:${this.account}:`)) {
        throw new Error(`certificateArn must belong to account ${this.account}`);
      }
    }

    // Phase 1 -------------------------------------------------------------------------------------------------
    // RETAIN: the nameserver set is fixed at creation and copied into tessero-website's NS record. Recreating
    // the zone while delegated would leave that NS dangling (outage, and a takeover shape).
    const zone = new route53.PublicHostedZone(this, 'Zone', {
      zoneName: ZONE_NAME,
      comment: `OpenVTI Client web properties (delegated from ${ZONE_NAME.split('.').slice(1).join('.')})`,
    });
    zone.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    (zone.node.defaultChild as cdk.CfnResource).overrideLogicalId(LOGICAL_IDS.zone);

    const bucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true, // a bad upload can be rolled back to the previous object version
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    (bucket.node.defaultChild as cdk.CfnResource).overrideLogicalId(LOGICAL_IDS.bucket);

    new cdk.CfnOutput(this, 'ZoneId', { value: zone.hostedZoneId });
    new cdk.CfnOutput(this, 'ZoneNameServers', {
      value: cdk.Fn.join(' ', zone.hostedZoneNameServers ?? []),
      description: `Four nameservers for the NS record 'openvti' in tessero-website (lib/dns-records.ts, id Copied29)`,
    });
    new cdk.CfnOutput(this, 'BucketName', { value: bucket.bucketName });

    // Phase 2 -------------------------------------------------------------------------------------------------
    let certificate: acm.Certificate | undefined;
    if (props.createCertificate || arn) {
      certificate = new acm.Certificate(this, 'Certificate', {
        domainName: HOSTS.apex,
        subjectAlternativeNames: [HOSTS.invite, HOSTS.witness],
        validation: acm.CertificateValidation.fromDns(zone), // only completes once the parent NS exists
      });
      certificate.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
      (certificate.node.defaultChild as cdk.CfnResource).overrideLogicalId(LOGICAL_IDS.certificate);
      new cdk.CfnOutput(this, 'CertificateArn', {
        value: certificate.certificateArn,
        description: 'Pass as -c certificateArn=<this> for phase 3',
      });
    }

    if (!arn) {
      new cdk.CfnOutput(this, 'Phase', {
        value: certificate
          ? 'phase 2 (zone + bucket + certificate). Add the distribution with -c certificateArn=<ISSUED>; see README.'
          : 'phase 1 (zone + bucket). Add the NS record in tessero-website, then deploy the certificate; see README.',
      });
      return;
    }

    // Phase 3 -------------------------------------------------------------------------------------------------
    // The invite/witness pages carry one inline <script>; allow exactly those by hash (no 'unsafe-inline').
    // Editing the script needs a redeploy of this stack (a new hash) before the upload.
    const dirs = props.scriptSourceDirs ?? Object.values(SITE_SOURCES);
    const hashes = [...new Set(dirs.flatMap((d) => inlineScriptHashes(d)))].sort();

    const headers = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      comment: `Security headers for ${ZONE_NAME} web properties`,
      securityHeadersBehavior: {
        strictTransportSecurity: { accessControlMaxAge: cdk.Duration.days(365), includeSubdomains: true, override: true },
        contentTypeOptions: { override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        contentSecurityPolicy: { contentSecurityPolicy: contentSecurityPolicy(hashes), override: true },
      },
    });

    const rewrite = new cloudfront.Function(this, 'HostRewrite', {
      comment: 'Host -> key prefix, index.html mapping; no redirects',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(REWRITE_FUNCTION_CODE),
    });

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: `OpenVTI Client web properties (${Object.values(HOSTS).join(', ')})`,
      domainNames: Object.values(HOSTS),
      certificate: acm.Certificate.fromCertificateArn(this, 'ImportedCertificate', arn),
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS, // http only; https is never redirected
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        compress: true,
        responseHeadersPolicy: headers,
        functionAssociations: [{ function: rewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      // A missing key is a 403 under OAC (no ListBucket): answer with the shared page and a real 404.
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 404,
        responsePagePath: ERROR_PAGE_PATH,
        ttl: cdk.Duration.seconds(10),
      })),
    });
    (distribution.node.defaultChild as cdk.CfnResource).overrideLogicalId(LOGICAL_IDS.distribution);

    const alias = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution));
    (Object.keys(HOSTS) as Array<keyof typeof HOSTS>).forEach((k) => {
      const recordName = k === 'apex' ? undefined : `${k}`;
      const cap = k.charAt(0).toUpperCase() + k.slice(1);
      new route53.ARecord(this, `${cap}A`, { zone, recordName, target: alias });
      new route53.AaaaRecord(this, `${cap}Aaaa`, { zone, recordName, target: alias });
    });

    new cdk.CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new cdk.CfnOutput(this, 'DistributionDomainName', { value: distribution.distributionDomainName });
  }
}


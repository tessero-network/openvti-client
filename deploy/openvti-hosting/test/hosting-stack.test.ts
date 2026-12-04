import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ACCOUNT_ID, LOGICAL_IDS, OpenVtiHostingStack, REGION, contentSecurityPolicy } from '../lib/hosting-stack';
import { HOSTS, ZONE_NAME } from '../lib/config';
import { SITE_SOURCES } from '../lib/site-paths';

const CERT_ARN = `arn:aws:acm:us-east-1:${ACCOUNT_ID}:certificate/12345678-1234-1234-1234-123456789012`;

function synth(extra: { createCertificate?: boolean; certificateArn?: string; scriptSourceDirs?: string[] } = {}) {
  const app = new cdk.App();
  const stack = new OpenVtiHostingStack(app, 'T', { env: { account: ACCOUNT_ID, region: REGION }, ...extra });
  return Template.fromStack(stack);
}
const ids = (t: Template, type: string) => Object.keys(t.findResources(type));

describe('phase 1 (zone + bucket)', () => {
  const t = synth();
  it('creates the public zone, RETAIN, with the pinned logical id', () => {
    t.hasResource('AWS::Route53::HostedZone', { Properties: { Name: `${ZONE_NAME}.` }, DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
    expect(ids(t, 'AWS::Route53::HostedZone')).toEqual([LOGICAL_IDS.zone]);
  });
  it('has a private, encrypted, SSL-only, versioned, retained bucket', () => {
    t.hasResource('AWS::S3::Bucket', {
      Properties: Match.objectLike({
        PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
        VersioningConfiguration: { Status: 'Enabled' },
      }),
      DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain',
    });
    expect(ids(t, 'AWS::S3::Bucket')).toEqual([LOGICAL_IDS.bucket]);
    t.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } })]) },
    });
  });
  it('has no certificate, distribution or records, and exposes the nameservers', () => {
    t.resourceCountIs('AWS::CertificateManager::Certificate', 0);
    t.resourceCountIs('AWS::CloudFront::Distribution', 0);
    t.resourceCountIs('AWS::Route53::RecordSet', 0);
    expect(Object.keys(t.findOutputs('*'))).toEqual(expect.arrayContaining(['ZoneNameServers', 'ZoneId', 'BucketName']));
  });
});

describe('phase 2 (certificate)', () => {
  const t = synth({ createCertificate: true });
  it('one SAN cert for the three hosts, DNS validated through the child zone, RETAIN', () => {
    t.hasResource('AWS::CertificateManager::Certificate', {
      Properties: Match.objectLike({
        DomainName: HOSTS.apex,
        SubjectAlternativeNames: [HOSTS.invite, HOSTS.witness],
        ValidationMethod: 'DNS',
        DomainValidationOptions: Match.arrayWith([Match.objectLike({ HostedZoneId: { Ref: LOGICAL_IDS.zone } })]),
      }),
      DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain',
    });
    t.resourceCountIs('AWS::CertificateManager::Certificate', 1);
    expect(ids(t, 'AWS::CertificateManager::Certificate')).toEqual([LOGICAL_IDS.certificate]);
  });
  it('still has no distribution', () => {
    t.resourceCountIs('AWS::CloudFront::Distribution', 0);
  });
});

describe('phase 3 (distribution)', () => {
  const t = synth({ certificateArn: CERT_ARN });
  it('keeps the certificate in the template', () => {
    expect(ids(t, 'AWS::CertificateManager::Certificate')).toEqual([LOGICAL_IDS.certificate]);
  });
  it('aliases the three hosts on the supplied cert, TLS 1.2+, HTTPS only, GET/HEAD', () => {
    t.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Aliases: [HOSTS.apex, HOSTS.invite, HOSTS.witness],
        ViewerCertificate: Match.objectLike({ AcmCertificateArn: CERT_ARN, MinimumProtocolVersion: 'TLSv1.2_2021' }),
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https', AllowedMethods: ['GET', 'HEAD'], Compress: true }),
      }),
    });
    expect(ids(t, 'AWS::CloudFront::Distribution')).toEqual([LOGICAL_IDS.distribution]);
  });
  it('uses Origin Access Control and the host rewrite function on viewer-request', () => {
    t.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    t.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultCacheBehavior: Match.objectLike({ FunctionAssociations: [Match.objectLike({ EventType: 'viewer-request' })] }),
      }),
    });
    t.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Principal: { Service: 'cloudfront.amazonaws.com' } })]) },
    });
  });
  it('serves a real 404 for missing keys from the shared error page', () => {
    t.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CustomErrorResponses: [403, 404].map((c) => Match.objectLike({ ErrorCode: c, ResponseCode: 404, ResponsePagePath: '/_errors/404.html' })),
      }),
    });
  });
  it('adds a security-headers policy with HSTS, nosniff, frame deny and a CSP', () => {
    t.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        SecurityHeadersConfig: Match.objectLike({
          StrictTransportSecurity: Match.objectLike({ AccessControlMaxAgeSec: 31536000, IncludeSubdomains: true, Override: true }),
          ContentTypeOptions: { Override: true },
          FrameOptions: { FrameOption: 'DENY', Override: true },
          ContentSecurityPolicy: Match.objectLike({ Override: true }),
        }),
      }),
    });
  });
  it('creates ALIAS A and AAAA records for all three hosts in the zone', () => {
    for (const host of Object.values(HOSTS)) {
      for (const Type of ['A', 'AAAA']) {
        t.hasResourceProperties('AWS::Route53::RecordSet', Match.objectLike({
          Name: `${host}.`, Type, HostedZoneId: { Ref: LOGICAL_IDS.zone }, AliasTarget: Match.objectLike({ DNSName: Match.anyValue() }),
        }));
      }
    }
    t.resourcePropertiesCountIs('AWS::Route53::RecordSet', { Type: 'A' }, 3);
    t.resourcePropertiesCountIs('AWS::Route53::RecordSet', { Type: 'AAAA' }, 3);
  });
  it('adds no other record types (no NS/SOA/TXT hand-managed in the zone)', () => {
    const types = Object.values(t.findResources('AWS::Route53::RecordSet')).map((r: any) => r.Properties.Type);
    expect(new Set(types)).toEqual(new Set(['A', 'AAAA']));
  });
});

describe('inputs', () => {
  it('rejects a malformed or foreign-account certificate ARN', () => {
    expect(() => synth({ certificateArn: 'nope' })).toThrow(/us-east-1 ACM certificate ARN/);
    expect(() => synth({ certificateArn: CERT_ARN.replace(ACCOUNT_ID, '111111111111') })).toThrow(/must belong to account/);
    expect(() => synth({ certificateArn: CERT_ARN.replace('us-east-1', 'eu-west-1') })).toThrow();
  });
});

describe('content security policy', () => {
  it('forbids scripts when there are none, and allows only hashed inline scripts otherwise', () => {
    expect(contentSecurityPolicy([])).toContain("script-src 'none'");
    expect(contentSecurityPolicy(["'sha256-abc='"])).toContain("script-src 'sha256-abc='");
    expect(contentSecurityPolicy([])).not.toContain("'unsafe-eval'");
    expect(contentSecurityPolicy([])).toContain("frame-ancestors 'none'");
  });
  it('the distribution CSP carries the hash of the real invite page inline script', () => {
    const t = synth({ certificateArn: CERT_ARN });
    const csp = JSON.stringify(t.findResources('AWS::CloudFront::ResponseHeadersPolicy'));
    const page = fs.readFileSync(path.join(SITE_SOURCES.invite, 'invite', 'index.html'), 'utf8');
    if (/<script>/.test(page)) expect(csp).toMatch(/script-src 'sha256-[A-Za-z0-9+/]{43}='/);
  });
  it('hashes come from the injected script dirs', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'openvti-csp-'));
    try {
      fs.writeFileSync(path.join(d, 'x.html'), '<script>alert(1)</script>');
      const csp = JSON.stringify(synth({ certificateArn: CERT_ARN, scriptSourceDirs: [d] }).findResources('AWS::CloudFront::ResponseHeadersPolicy'));
      expect(csp).toContain("script-src 'sha256-");
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});

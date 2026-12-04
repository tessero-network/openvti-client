import * as cdk from 'aws-cdk-lib';
import { ACCOUNT_ID, REGION, OpenVtiHostingStack } from '../lib/hosting-stack';

const app = new cdk.App();

// Refuse to synthesize against any account other than the intended one.
const account = process.env.CDK_DEFAULT_ACCOUNT;
if (account && account !== ACCOUNT_ID) {
  throw new Error(`Refusing to run: credentials resolve to account ${account}, expected ${ACCOUNT_ID}.`);
}

// Phase 1: no context. Phase 2: -c createCertificate=true.
// Phase 3: -c certificateArn=<ISSUED us-east-1 cert ARN> (keeps the certificate in the template).
new OpenVtiHostingStack(app, 'OpenVtiHosting', {
  env: { account: account ?? ACCOUNT_ID, region: REGION },
  createCertificate: String(app.node.tryGetContext('createCertificate')) === 'true',
  certificateArn: app.node.tryGetContext('certificateArn'),
});

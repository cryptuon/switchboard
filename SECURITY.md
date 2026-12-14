# Security Policy

Switchboard is alpha software. The Solana programs and services have not been audited and are not deployed with real funds.

## Reporting a vulnerability

Please do **not** open a public issue, discussion or pull request for a security problem.

1. **Preferred:** use GitHub private vulnerability reporting. Go to the [Security tab](https://github.com/cryptuon/switchboard/security) and choose **Report a vulnerability**.
2. **Fallback:** email **contact@cryptuon.com** with the subject line `SECURITY: switchboard`.

Expect an initial acknowledgement within 72 hours.

Please include:

- A description of the vulnerability and its potential impact
- Steps to reproduce, or a proof of concept (a failing test is ideal)
- The commit you tested
- Any mitigation you have in mind

## Coordinated disclosure

We will work with you to confirm the issue, agree on severity, and prepare a fix. We ask that you:

- Give us a reasonable window to ship a fix before public disclosure
- Test only against local validators, devnet deployments you control, or local services, never against other people's programs, infrastructure or data
- Do not use a vulnerability beyond what is needed to demonstrate it

We credit reporters in the release notes unless they prefer to stay anonymous. There is no bug bounty at this time.

## Scope

In scope: the Anchor programs in `packages/programs/`, the services in `packages/services/`, the SDK in `packages/sdk/`, and the deployment configuration in this repository.

Out of scope: third-party dependencies (please report upstream first), the documentation and marketing websites, and issues caused by misconfigured user infrastructure.

## Supported versions

Fixes land on `main`. There are no tagged releases yet.

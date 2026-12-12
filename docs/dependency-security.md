
# Dependency Security Review

Review date: December 12, 2026

## Current assessment

- Runtime: Node.js 22
- Production dependency audit: 0 reported vulnerabilities
- Full dependency audit: 18 moderate findings
- Automated tests: 24 passing
- ESLint quality checks: passing

## Outstanding findings

The remaining npm audit findings originate from
development-tool dependencies associated with Jest.

Underlying affected packages:
- glob
- minimatch

The 18 reports include inherited findings associated
with packages in Jest's dependency tree.

## Remediation assessment

Jest 30.5.2 currently requires glob versions in the
10.x and 13.x major-version families.

An experimental glob 14.0.8 override produced an
invalid npm dependency tree and was reverted.

No forced dependency upgrades were retained.

## Risk and mitigation

These findings remain unresolved; a clean production
dependency audit does not eliminate development or
CI security risk.

Current mitigations:
- Use reproducible npm ci installations.
- Run automated tests and quality checks in CI.
- Audit production dependencies for high-severity findings.
- Avoid untrusted glob patterns and unnecessary
  exposure of development tooling to untrusted inputs.
- Monitor upstream Jest, glob, and minimatch releases.

## Follow-up

Reassess outstanding development dependency findings
when upstream packages publish compatible updates.

# Security Policy

## Supported Versions

Security fixes are released for the latest `0.x` minor line. Older versions are not actively maintained.

| Version | Supported |
| ------- | --------- |
| Latest `0.x` minor release (see [`CHANGELOG.md`](CHANGELOG.md) or [Releases](https://github.com/timothyjordan/testbotpro/releases)) | Yes |
| Older `0.x` releases | No |

## Reporting a Vulnerability

Please do not open a public GitHub issue for an undisclosed security vulnerability.

Report vulnerabilities privately using either option:

1. **GitHub Private Vulnerability Reporting (preferred):** [Open a private security advisory](https://github.com/timothyjordan/testbotpro/security/advisories/new).
2. **Email:** Send details to `timothy@timothyjordan.com`.

## Scope

This policy covers:

- The `testbotpro` CLI and Node.js packages.
- The black-box façade and sandbox barrier (`src/sandbox/` and language adapter barriers).
- End-to-end test runners (`e2e-http`, `e2e-browser`, `e2e-cli`).
- The GitHub composite action (`action.yml`).
- The documentation and marketing site (`testbotpro.dev`).

## What to Include

To help reproduce and triage the issue quickly, please include:

- A clear description of the vulnerability and its security impact.
- Minimal reproduction steps, a proof of concept, or the exact CLI invocation.
- Affected `testbotpro` version, Node.js version, operating system, and relevant flags or configuration.
- Any suggested remediation or workaround, if known.

## Response Expectations

- **Acknowledgement:** Best-effort acknowledgement within 3 business days.
- **Triage and updates:** Once confirmed, we will share a target timeline and status updates as a fix is prepared.
- **Coordinated disclosure:** Please allow time for a fix and release before public disclosure. We will credit reporters in the advisory and release notes unless you prefer to remain anonymous.

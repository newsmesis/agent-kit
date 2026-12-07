# Security policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub security advisories:
https://github.com/newsmesis/agent-kit/security/advisories/new

Please do not open a public issue for a vulnerability. Include the package and version, steps to reproduce, and the impact you
expect. We will acknowledge the report and keep you informed as we fix it.

## Scope

This repository contains the `newsmesis` SDK, `newsmesis-cli`, `newsmesis-mcp`, agent skills and registry metadata. The packages
call only the public, read-only Newsmesis API and store no credentials. Access tokens and client secrets, if you use them, come
from your environment; never commit them.

Problems with the Newsmesis website or API itself can be reported through the same advisory form.

# Security

Report vulnerabilities privately through GitHub's repository security reporting feature if available. Provide the affected version and the conditions needed to reproduce the behavior. Remove NAS tokens, gateway keys, login URLs, personal data and local audit files from submissions.

The gateway binds to loopback by default. Each MCP client gets a revocable key and a device grant. Keep the admin key on the management host. For remote clients, route only `/mcp` through an HTTPS reverse proxy. See the [deployment guide](docs/deployment.md) for the trust boundary around NAS ACLs, symbolic links, downloading and Docker.

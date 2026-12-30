# Reporting a security concern

Please report suspected security issues privately. This includes concerns about contracts, wallet or email sessions, the frontend, keeper behavior, deployment tooling and access to earlier seasons.

## Contact the maintainers

1. On the official repository, open **Security** and use **Report a vulnerability** if the option is available.
2. If private reporting is unavailable, use a private contact explicitly published by the maintainers for this project. If none is listed, ask for a private reporting channel in a public issue. A message such as “Please provide a private channel for a security report” is sufficient.
3. Keep technical details, attachments and any proposed fix private until you have coordinated disclosure with the maintainers. Avoid public issues, pull requests and public paste services for sensitive reports.

## What to include privately

- The affected component and version or commit. For an on-chain observation, include the network, season, round and public contract address if relevant.
- The expected behavior, what you observed and the possible impact on users. State whether the observation came from a local test or an existing public record.
- A minimal local reproduction using synthetic data, if available. Redact identifying information from logs, screenshots and transaction references.

Never send a recovery phrase, private key, one-time login code, session cookie, access token, signing request or full environment file. If a credential has already been exposed, revoke or rotate it through its issuer. A report does not require transferring funds or connecting a wallet.

## Scope and limitations

Use isolated local fixtures for reproduction. This policy gives no authorization to test deployed services, interact with other users' accounts or funds, or disrupt the public game, RPC providers or third-party services.

The [test deployment](TEST-LAUNCH.md) uses mock assets. Earlier seasons may still support claims and withdrawals, so identify the affected season even when a newer one is live. The [hardening notes](HARDENING.md) describe engineering checks. The [release rehearsal](MAINNET-READINESS.md) documents remaining production work. Neither document establishes an independent audit or a guarantee of safety.

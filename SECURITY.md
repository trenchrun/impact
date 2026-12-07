# Security policy

## Supported versions

Security fixes go into `main`, which deploys to [trenchrun.github.io/impact](https://trenchrun.github.io/impact/).

## Reporting a vulnerability

Report it privately through GitHub's [private vulnerability reporting](https://github.com/trenchrun/impact/security/advisories/new), never in a public issue or pull request. Include what it lets an attacker do, the steps to reproduce it, and the browser and commit you used.

## Scope

Impact runs entirely in your browser: no server, account or API key, and it loads nothing from other origins. The reports that matter most break that, for example:

- a way to make the page load anything from another origin, or send anything anywhere;
- script injection through a character's name, description or idea, or through the URL's parameters;
- a pull request that gets the workflow to publish to the site or to write to the repository.

## Response

Impact has one maintainer, so the response is best effort:

- an acknowledgement within 7 days;
- a fix on `main`;
- credit in the security advisory, if you want it.

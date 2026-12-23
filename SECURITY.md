# Security policy

## Supported versions

Only the latest version on the `main` branch is supported.

## Reporting a vulnerability

Please don't report security problems in public issues.

Use GitHub's private reporting instead: open the repository's **Security** tab and choose **Report a vulnerability**. Include what you found, how to reproduce it, and what an attacker could do with it.

You should get a reply within 7 days. Once the problem is confirmed, a fix will be released as soon as possible and you'll be credited in the changelog unless you'd rather not be.

## Scope

Things worth reporting include:

- Text from the sheet, a look-up, a typed answer or a connector being run as HTML or script on the page.
- Typed text being written to a Google Sheet as a formula.
- The page sending data anywhere other than the user's own Google Sheet, the speech services described in the README, or the user's own downloads.
- Anything in the exported Anki file that could run as script inside Anki.

Letterwise has no server and stores nothing outside the user's browser and their own Google Sheet.

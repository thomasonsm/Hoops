# Hoops Chalk Talk

Animated basketball whiteboard for youth practice, with a play designer and a playbook per team.

- `public/` is the site. `index.html` is the whole app; the other files are the home-screen icon, app manifest and offline cache.
- `netlify/functions/data.mts` is the save service at `/api/data`. It keeps teams and plays in Netlify Blobs. Reading is open; changing anything needs the coach passcode in the `COACH_CODE` environment variable.
- `netlify/lib/core.mjs` holds the playbook logic the function uses.

There is no build step. Pushing to `main` deploys.

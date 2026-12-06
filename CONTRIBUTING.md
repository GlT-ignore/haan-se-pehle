# Contributing

## Branches

`main` is the only long-lived branch and takes changes by pull request only.

Name branches `<type>/<story-id>-<slug>`, where the type is one of `feature`, `bugfix`, `hotfix` or `release`. Examples: `feature/S9-readback`, `bugfix/S12-one-word-answer`. Work with no story uses a plain slug, like `feature/docker-scaffold`.

## Pull requests

Title: the story id, a colon, then what it does in the imperative. Example: `S9: Read the answer back before checking it`.

Fill in the template. Keep test counts out of the description.

Pull requests are squash merged, so the title becomes the commit on `main`. CI must pass: `checks`, `smoke` and `guard`.

## Before you push

1. `npm run verify` is green (typecheck, lint, test, build, guard). For content-only changes, `npm test` and `npm run guard` are enough.
2. `git log origin/main..HEAD --format='%an <%ae>'` shows the email you chose for this repo.
3. Any changed screen has a 360 px screenshot in the pull request; audio or mic changes were tried on a real phone.
4. The diff has no real names, phone numbers, keys or patient details. Demo people are Ramesh, Sunita and the five doctors: Dr. Mehta, Dr. Iyer, Dr. Rao, Dr. Khan and Dr. Reddy.
5. Never force-push a branch someone else pulled.

## Commit identity

Set a per-repo identity before your first commit. The email is visible to anyone who can see the repo, so pick one you are fine sharing. Your GitHub noreply address, shown in GitHub under Settings, Emails, keeps your inbox private:

```sh
git config user.name "Your Name"
git config user.email "<id>+<username>@users.noreply.github.com"
```

Never use a work email.

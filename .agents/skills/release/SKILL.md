---
name: release
description: Release crescent when the maintainer asks, and never otherwise. Merge the commit on main they tried into the release branch through a merge-commit pull request, then tag it, start the next version on main, and close the validation issues the release carries. Also covers shipping one urgent fix alone as a patch release from release.
---

# Releasing crescent

Do this only when the maintainer asks. Don't open the release pull request, merge into `release` or tag a release otherwise. The examples release 0.26.0.

## The branches

Two branches carry crescent. `main` is where every change is merged, and `release` holds what has shipped and is where every release is cut. `main` always says, in `version` in `app/package.json`, the version it will ship as.

Every change merged into `main` since the last release has its issues labeled `validation`, each with a comment on what to try. The maintainer tries them all by hand on `main`, usually on a weekend, before a release.

## A release

1. **Before merging:** every change on `main` since the last release has been tried by hand. The maintainer has also read the diff of what runs with the user's rights or ships code, since a hand test shows what a change does and not what else it carries. `<commit>` is the commit on `main` they tried:

   ```sh
   git diff origin/release...<commit> -- app/installer app/shell app/scripts app/src/update.ts app/src/mcp.ts app/src/agent-cli.ts app/src/claude-cli.ts app/src/codex-cli.ts app/package.json app/package-lock.json .github
   ```

2. **Open the pull request:** merge that commit into `release` through a pull request from a copy of it, so that a change merged into `main` after it stays out of the release:

   ```sh
   git push origin <commit>:refs/heads/chore/release-0.26.0
   gh pr create --base release --head chore/release-0.26.0 --title "chore: release 0.26.0"
   ```

   After a patch release, this pull request conflicts in the version alone. Resolve that in a worktree on the copy's branch: merge `origin/release` into it, keep `main`'s version, and push that before opening the pull request.

3. **Merge it:** once CI has passed, merge it with a merge commit (`gh pr merge <number> --merge`). It is the one pull request that is not rebased, since a rebase would give every commit a new ID and `release` would stop sharing `main`'s history.

4. **Tag it,** when asked to push: tag the merge on `release` and push the tag. This leaves the checkout where it is:

   ```sh
   git fetch origin && git tag v0.26.0 origin/release && git push origin v0.26.0
   ```

   The release workflow refuses a tag that is not on `release`.

5. **Start the next version:** once the workflow has published the release, start the next version on `main` at once. Bump `version` in `app/package.json` and `app/package-lock.json` to the next minor version, unless the maintainer names another. Do it in a pull request from `chore/start-0.27.0`, titled `chore: start 0.27.0`, merged like any other (the `ship-change` skill).

6. **Close the validation issues:** close every open issue labeled `validation` whose fix the release carries, in this repository and in `elmir-mamedov/kb25-feedback` (`gh issue list -R <repo> --label validation`). Each gets a comment naming the version that ships its fix: `Released in 0.26.0.` They are the fixes the maintainer tried on `main`.

## A patch release

A fix that cannot wait for the rest of `main` to be tried ships on its own, as a patch release from `release`:

1. Cut its branch from `origin/release`, and bump the version to the next patch (0.26.1) in it.
2. Merge its pull request into `release` (`gh pr create --base release`), rebased like any other.
3. Tag and publish it as above.
4. Bring the fix, without the bump, to `main` in a pull request of its own (`git cherry-pick`).

The next release's pull request then conflicts in the version (step 2 above).

## What the workflows do

- **`.github/workflows/release.yml`:** builds the zip, installs it for real on macOS and Windows runners, and updates it in place with `KB25_UPDATE=1`. It smoke-tests the result (`app/scripts/smoke-installed.mjs`), and only then publishes the GitHub Release the one-liners download: `kb25.zip`, `install.sh`, `install.ps1`, and `VERSION`. Installed copies read `VERSION` to learn that a newer release is out.
- **`.github/workflows/ci.yml`:** runs typecheck and tests on Linux, macOS and Windows for every pull request into `main` or `release`, and for every push to either. Both branches require those checks to pass before a pull request merges.

---
name: ship-change
description: Finish a change in the crescent repository once it is committed and `npm run typecheck` and `npm test` pass. Ask the maintainer whether to try it in crescent dev first or open the pull request now, then follow the steps here. They cover the hand test, catching up with main, the pull request with its CI and rebase merge, marking the issues it resolves for validation, and removing the worktree. Use it whenever a piece of work on a branch is done.
---

# Finishing a change

A change is finished when it is committed on its own branch, in its own worktree, and `npm run typecheck` and `npm test` pass (from `app/`). Ask the maintainer one question: open crescent dev on this branch for them to try, or open the pull request and merge it into `main` now? For a change with nothing to try, such as docs or tests alone, ask only about the pull request. Push nothing before they answer. Then:

## 1. Try it first

- Start `npm run dev` in the background from your worktree and open the window with `open -a "crescent dev"`.
- The window opens whatever server answers on port 4000, so stop any other dev server there first.
- If the change touches `app/shell/`, run `npm run app:install` from your worktree first, so the window is the one you built.
- On Windows and Linux, where there is no crescent dev, give them `http://localhost:4000` instead.
- Offer to try a change to how crescent runs on Windows in the Windows VM too (the `windows-vm` skill), once the maintainer has started the VM.

Fix and commit what they find, then ask again. Once they are satisfied, stop the dev server and go on with step 2.

## 2. Catch up with `main`

Run `git fetch origin`, then check that `main` has not moved since you branched: `git merge-base --is-ancestor origin/main HEAD` fails when it has. If it has, rebase onto it (`git rebase origin/main`) and run `npm run typecheck` and `npm test` again.

## 3. Open the pull request and merge it

Push the branch and open its pull request against `main` (`gh pr create --base main`). It gives a short summary, how it was verified, the paths it touches, and screenshots for a UI change. It links what it resolves, a feedback report as `elmir-mamedov/kb25-feedback#<number>`.

Wait for CI (`gh pr checks <number> --watch`). Once every check has passed, merge it with `gh pr merge <number> --rebase`.

- GitHub deletes the merged branch on its side. `--delete-branch` would fail in a worktree, because it tries to check out `main`, which the main checkout holds.
- Never merge with a check failing or still running. Don't use `--auto`, which merges at once on a branch that requires no checks.
- If a check fails, fix it and squash the fix into the commit it belongs to. Then push with `--force-with-lease` and wait again.
- If the merge is refused because `main` moved, go back to step 2.

Rebase and merge puts each commit on `main`, and later on `release`, as written. So every commit on the branch should be one finished, passing change, with fixups squashed into the commit they fix before the merge.

After the merge, check whether it left a pull request from a fork conflicting (the `contributor-pr` skill), and tell the maintainer if it did.

## 4. Mark its issues for validation

Give every issue the change resolves the `validation` label, whether it is in this repository or a feedback report in `elmir-mamedov/kb25-feedback` (`gh issue edit <number> -R <repo> --add-label validation`). Leave it open: it closes when the release that carries the fix ships (the `release` skill).

Then comment on it (`gh issue comment <number> -R <repo>`), linking the merged pull request.

- When the change can be tried by hand, the comment says briefly what to try and how, so the maintainer can test it on `main` from the comment alone. That means where to go in crescent dev, what to do, what should happen, and on which system, if it is on only one.
- When it cannot be tried by hand (a license, a refactor, a CI or docs change), a sentence or two on what changed is the whole comment.
- An issue the change only partly resolves gets the comment, saying what is left, but not the label.

Then give the maintainer the merged pull request's link.

## 5. Remove the worktree

From the main checkout:

1. Run `npm run uat:update` from `app/`. It fast-forwards the main checkout to the `main` you just merged into, and runs `npm install` when the lockfile changed. crescent UAT, the maintainer's everyday crescent, runs the main checkout, and nothing else brings it up to date.
2. If you ran `npm run app:install` in your worktree, run it again. Otherwise crescent dev would start the server of a folder that is gone.
3. Run `git worktree remove <worktree>` and `git branch -D <branch>`.

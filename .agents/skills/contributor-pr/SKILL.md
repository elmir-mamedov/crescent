---
name: contributor-pr
description: Handle a pull request to crescent from a fork. Read its whole diff before anything of it runs, and rebase it onto main when it conflicts and allows edits by maintainers. Test it commit by commit, push with a lease, and draft the comment for its author. After every merge into main, check whether a fork's pull request was left conflicting.
---

# A contributor's pull request

A pull request from a fork is one its author cannot merge. It stays open while other changes land on `main`, and one of them that touched the same lines leaves it conflicting.

## Read it before anything of it runs

Follow the rule under Security in the root `AGENTS.md`, which says what to look hardest at. Read the fork's whole diff before `npm install`, `npm test`, `npm run dev` or `npm run app:install` runs in its worktree, and read what each later push adds before running it again. Nothing of the branch runs while a question about it is waiting for the maintainer.

## Rebasing one that conflicts

The maintainer's agents rebase a contributor's conflicting pull request themselves, rather than wait for its author, when it allows edits by maintainers (`gh pr view <number> --json maintainerCanModify`). When edits by maintainers are off, draft a comment for the maintainer to post that asks the author to rebase, and stop there.

1. Fetch it: `git fetch origin pull/<number>/head:refs/remotes/pr/<number>`. Don't use `gh pr checkout`, which switches the checkout it runs in.
2. Make a worktree from `pr/<number>` and rebase it onto `origin/main`.
3. Resolve the conflicts and nothing else, so each commit keeps its author and message. Whatever a review turns up becomes a follow-up issue in `elmir-mamedov/kb25-feedback`, not a commit on their branch.
4. Once you have read the diff, test each commit checked out in the worktree. Don't use `git rebase --exec`: its git environment leaks into the tests and points their throwaway `git init` at the real repository.
5. Push to their branch, with the head you replaced as the lease, so that a commit they pushed meanwhile is refused rather than lost:

   ```sh
   git push --force-with-lease=<branch>:<old head> https://github.com/<owner>/<repo>.git HEAD:<branch>
   ```

6. Draft a comment for the maintainer to post. It tells the author that the branch was rebased and that they should reset theirs to it before pushing again.

## After a merge into `main`

Check whether the merge left an open pull request from a fork conflicting (`gh pr list --base main --json number,isCrossRepository,mergeable`). `CONFLICTING` is a conflict, and `UNKNOWN` means GitHub has not worked it out yet. If one is conflicting, tell the maintainer and offer the rebase.

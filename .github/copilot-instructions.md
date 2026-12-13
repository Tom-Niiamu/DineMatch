# DineMatch repository workflow

For requested DineMatch code changes:

1. Confirm the repository remote is `https://github.com/Tom-Niiamu/DineMatch.git`, the current branch is `main`, and the worktree has no unrelated user changes. Never stage or commit unrelated files.
2. Make the smallest change that satisfies the request. Preserve existing user data, secrets, and deployment settings.
3. Run `npm test` and `npm run build`; for JavaScript changes, also run `node --check script.js` and `git diff --check`.
4. Fetch `origin` and confirm `main` is based on the latest `origin/main`. If the remote advanced, changes conflict, the worktree contains unexpected edits, or checks fail, stop and report instead of overwriting or force-pushing.
5. After checks pass, stage only files changed for the requested task, commit them, and push with a normal `git push origin main`. The user has authorized this for routine, requested DineMatch code changes; do not ask for routine push approval again.
6. Verify the pushed commit and relevant deployment evidence. Do not claim Render deployment unless confirmed by Render status or by the live site serving the new assets. If Render deployment metadata is unavailable, state that limitation.

Do not publish changes for review-only tasks, plans, or investigations that did not modify project files. Do not force-push, alter DNS, change hosting providers, or perform destructive data operations.

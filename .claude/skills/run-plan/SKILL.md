---
name: run-plan
description: Run a feature plan's steps unattended with scripts/run_plan.sh from this session, relaying its gates to the user. Use when the user asks to run, execute or automate a plan's steps unattended, including from Remote Control.
---

# Run a plan unattended

`scripts/run_plan.sh` implements the steps (its header lists the options); this session only starts it and relays its gates. Never edit the worktree, answer a gate yourself, or read the step logs unless the user asks.

1. Take the plan folder (`feature-plans/<feature-id>`) and the options the user names: `--from`, `--to`, `--launch`, `--no-review-gates`, `--budget`. Don't ask about options they didn't mention.
2. Run `scripts/run_plan.sh --relay <options> <plan folder>` with Bash `run_in_background: true`. A run lasts hours; don't poll it, its exit notifies you.
3. When it exits:
   - **0, done:** send a push notification, then report the commits (`git -C .claude/worktrees/<feature-id> log --oneline main..`) and the run's last line. When it lists review pages passed without a gate, publish each as in 4 and give their links.
   - **3, a gate:** send a push notification naming what's needed ("step 3: review the household layer"), read `<git common dir>/plan-runs/<feature-id>/gate.md`, and ask with `AskUserQuestion`: the gate's options, its recommendation first, plus "Stop the run". Then rerun in the background with the same options and `--from <step> --answer '<answer>'`, quoted for the shell: the choice's label, with the user's notes when they add any. On "Stop the run", don't rerun; say the same command resumes it later.
   - **4, a start-up question** (the worktree or branch already exists), printed on stderr: ask it; on yes, rerun with `--yes`.
   - **Any other code:** show the error lines and the log path, and ask how to go on.
4. A gate's `review:` line names a review page, copied under the run folder with the files it references. Read the page whole, publish it as a new private Artifact with those files (`files`, at their paths relative to the page), and put the link in the question. A page that ends in a summary to paste back is answered with that summary, through the question's Other.

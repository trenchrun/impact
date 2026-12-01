#!/bin/bash

# Implements a feature plan's steps unattended, each in a headless Claude Code session in the plan's worktree (the autonomous-developer
# skill's Unattended runs section), and commits each step once the gate passes on it.
# Usage: scripts/run_plan.sh [options] feature-plans/<feature-id>
# --from <step>, --to <step>: the steps to run, all by default. --from resumes a step's interrupted session when it has one.
# --launch approves opening the app in the user's browser where the steps specify it; without it each open is a gate.
# --no-review-gates passes the UI reviews the steps specify on the sessions' own checks; the run lists their pages at its end.
# --budget <usd> caps each session call at that API-equivalent cost (not what a subscription bills); uncapped by default.
# --relay is for a session relaying gates (the run-plan skill). It never reads the terminal: at a gate it writes
# plan-runs/<feature-id>/gate.md, with the review page's folder copied under review/, and exits 3; at a start-up question it
# prints it and exits 4. --from <step> --answer <text> resumes the gate (empty: its default); --yes answers yes.
# A new worktree gets npm ci. The gate runs npm test, npm run typecheck and npm run build, those present, on the step's commit; a
# failing gate goes back to the session twice before it waits for the user. Logs stay in <git common dir>/plan-runs/<feature-id>/;
# commits stay local.

usage() {
	echo "Usage: scripts/run_plan.sh [--from <step>] [--to <step>] [--launch] [--no-review-gates] [--budget <usd>] [--relay]" \
		"[--answer <text>] [--yes] feature-plans/<feature-id>" >&2
	exit 1
}

fail() {
	echo "run_plan: $1" >&2
	exit 1
}

from=1
to=""
launch=0
review_gates=1
budget=""
relay=0
answer_given=0
answer_arg=""
yes=0
plan=""
while [ $# -gt 0 ]; do
	case "$1" in
		--from) [ $# -ge 2 ] || usage; from=$2; shift 2 ;;
		--to) [ $# -ge 2 ] || usage; to=$2; shift 2 ;;
		--launch) launch=1; shift ;;
		--no-review-gates) review_gates=0; shift ;;
		--budget) [ $# -ge 2 ] || usage; budget=$2; shift 2 ;;
		--relay) relay=1; shift ;;
		--answer) [ $# -ge 2 ] || usage; answer_arg=$2; answer_given=1; shift 2 ;;
		--yes) yes=1; shift ;;
		-*) usage ;;
		*) [ -z "$plan" ] || usage; plan=$1; shift ;;
	esac
done
[ -n "$plan" ] || usage
[[ $from =~ ^[1-9][0-9]*$ ]] || fail "--from must be a step number, got '$from'."
[ -z "$to" ] || [[ $to =~ ^[1-9][0-9]*$ ]] || fail "--to must be a step number, got '$to'."
[ -z "$budget" ] || [[ $budget =~ ^[0-9]+(\.[0-9]+)?$ ]] || fail "--budget must be an amount in USD, got '$budget'."
for tool in claude python3 git node npm; do
	command -v "$tool" > /dev/null || fail "$tool not found."
done

common_dir=$(git rev-parse --path-format=absolute --git-common-dir) || exit 1
main=$(dirname "$common_dir")
plan=${plan%/}
if [ -d "$plan" ]; then
	plan_abs=$(cd "$plan" && /bin/pwd -P)
else
	plan_abs="$main/$plan"
fi
plan_rel=${plan_abs#"$main"/}
[[ $plan_rel =~ ^feature-plans/[^/]+$ ]] || fail "$plan is not a plan folder under $main/feature-plans/."
[ -f "$plan_abs/summary.md" ] || fail "$plan_rel has no summary.md."
id=$(basename "$plan_abs")

steps=()
while IFS= read -r step; do
	steps+=("$step")
done < <(ls "$plan_abs" | sed -n 's/^step\([0-9][0-9]*\)\.md$/\1/p' | sort -n)
[ ${#steps[@]} -gt 0 ] || fail "$plan_rel has no step files."
last=${steps[${#steps[@]} - 1]}
to=${to:-$last}
[ -f "$plan_abs/step$from.md" ] || fail "$plan_rel has no step$from.md."
[ -f "$plan_abs/step$to.md" ] || fail "$plan_rel has no step$to.md."
[ "$from" -le "$to" ] || fail "--from $from is after --to $to."

wt="$main/.claude/worktrees/$id"
branch="worktree-$id"
run_dir="$common_dir/plan-runs/$id"
body_file="$run_dir/body.txt"
# the review pages --no-review-gates passed, kept across the reruns that answer gates
reviews="$run_dir/reviews.txt"
[ "$answer_given" = 1 ] || rm -f "$reviews"
msg_file="$run_dir/commit_message.txt"
mkdir -p "$run_dir" || exit 1

# sessions read the autonomous-developer skill from the worktree, so it needs the Unattended runs section before the run starts
skill=.claude/skills/autonomous-developer/SKILL.md
if [ -d "$wt" ]; then
	skill_text=$(cat "$wt/$skill" 2> /dev/null)
	skill_where=$wt
elif git show-ref --verify --quiet "refs/heads/$branch"; then
	skill_text=$(git show "$branch:$skill" 2> /dev/null)
	skill_where="branch $branch"
else
	skill_text=$(git show "main:$skill" 2> /dev/null)
	skill_where="main"
fi
grep -q '^## Unattended runs' <<< "$skill_text" \
	|| fail "$skill in $skill_where has no Unattended runs section; commit it on main (and bring it into $branch when that exists)."

# asks $1 on the terminal; succeeds on y. With --yes it succeeds; with --relay it prints $1 and exits 4.
confirm() {
	local reply
	[ "$yes" = 0 ] || return 0
	if [ "$relay" = 1 ]; then
		echo "run_plan: $1 Rerun with --yes to go ahead." >&2
		exit 4
	fi
	read -r -p "$1 [y/N] " reply < /dev/tty || return 1
	[[ $reply == [yY]* ]]
}

if command -v caffeinate > /dev/null; then
	caffeinate -i -w $$ &
fi

if [ -d "$wt" ]; then
	[ "$from" != 1 ] || [ "$answer_given" = 1 ] || confirm "Worktree $wt exists. Run from step 1 in it?" || exit 1
	current=$(git -C "$wt" rev-parse --abbrev-ref HEAD) || exit 1
	[ "$current" = "$branch" ] || fail "$wt is on $current, not $branch."
elif [ "$from" != 1 ]; then
	fail "no worktree $wt for step $from; later steps continue in step 1's worktree."
elif git show-ref --verify --quiet "refs/heads/$branch"; then
	confirm "Branch $branch exists without a worktree. Check it out in $wt?" || exit 1
	git worktree add "$wt" "$branch" || exit 1
else
	git worktree add --no-track -b "$branch" "$wt" main || exit 1
fi
if [ -f "$wt/package-lock.json" ] && [ ! -d "$wt/node_modules" ]; then
	echo "run_plan: installing dependencies in $wt"
	(cd "$wt" && npm ci --no-audit --no-fund) > "$run_dir/npm-ci.log" 2>&1 || fail "npm ci failed in $wt; see $run_dir/npm-ci.log."
fi

if [ "$launch" = 1 ]; then
	launch_text="approved where the step specifies it"
else
	launch_text="not approved, so each open is a gate"
fi
if [ "$review_gates" = 1 ]; then
	review_text="UI reviews are gates."
else
	review_text="Review gates are off: UI reviews pass on your own checks."
fi
n=""
total_cost=0

stop() {
	[ -z "$n" ] || echo "run_plan: stopped at step $n; resume with --from $n."
	exit 1
}
trap 'echo; stop' INT

notify() {
	printf '\a'
	command -v osascript > /dev/null || return 0
	osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title (item 2 of argv)' -e 'end run' \
		"$1" "run_plan: $id" > /dev/null 2>&1
}

# shows $body_file under the heading $1, reads the user's answer ($2 when empty; :stop ends the run) and sets the session's
# next message to $3 followed by it. With --relay it writes the gate to gate.md, keeps $2 and $3 for --answer, and exits 3.
ask() {
	if [ "$relay" = 1 ]; then
		{ printf '%s\n' "$2"; printf '%s' "$3"; } > "$run_dir/step$n.pending"
		{ echo "# Step $n: $1"; echo; cat "$body_file"; echo; echo "Default answer: $2"; } > "$run_dir/gate.md"
		echo
		cat "$run_dir/gate.md"
		echo "run_plan: waiting at a gate; resume with --relay --from $n --answer '<answer>'."
		exit 3
	fi
	local answer
	notify "Step $n: $1"
	echo
	echo "==== Step $n: $1 ===="
	cat "$body_file"
	echo "===="
	read -r -p "Answer (empty: '$2'; :stop ends the run): " answer < /dev/tty || stop
	[ "$answer" != ":stop" ] || stop
	message="$3${answer:-$2}"
}

# sends $1 to the step's session (a new one when $session is empty); sets session, subtype and status, writes the report
# body to $body_file
call() {
	local args=(-p --output-format json --model opus --effort xhigh --permission-mode auto --permission-prompts none
		--add-dir "$plan_abs" --disallowedTools AskUserQuestion)
	[ -z "$budget" ] || args+=(--max-budget-usd "$budget")
	[ -z "$session" ] || args+=(--resume "$session")
	calls=$((calls + 1))
	local out="$run_dir/step$n.$calls.json" parsed cost denials
	echo "run_plan: step $n, session call $calls started at $(date +%H:%M)"
	# the message goes on stdin, so an answer starting with - isn't read as an option
	printf '%s' "$1" | (cd "$wt" && claude "${args[@]}") > "$out" 2> "$run_dir/step$n.$calls.err"
	parsed=$(python3 - "$out" "$body_file" <<'EOF'
import json, re, sys

out_path, body_path = sys.argv[1:3]
try:
    with open(out_path) as f:
        result = json.load(f)
except (OSError, ValueError):
    result = {}
lines = (result.get("result") or "").splitlines()
status, body = "", "\n".join(lines)
for i, line in enumerate(lines):
    match = re.fullmatch(r"\s*status:\s*(DONE|NEEDS_INPUT)\s*", line)
    if match:
        rest = lines[i + 1:]
        if rest and rest[0].strip() == "---":
            rest = rest[1:]
        status, body = match.group(1), "\n".join(rest)
        break
with open(body_path, "w") as f:
    f.write(body.strip() + "\n")
print(result.get("session_id", ""))
print(result.get("subtype", ""))
print(status)
print(f"{result.get('total_cost_usd', 0):.2f}")
print(len(result.get("permission_denials") or []))
EOF
	) || exit 1
	{ read -r session; read -r subtype; read -r status; read -r cost; read -r denials; } <<< "$parsed"
	[ -n "$session" ] || fail "step $n's session call $calls returned no result; see $run_dir/step$n.$calls.err."
	echo "$session" > "$run_dir/step$n.session"
	total_cost=$(awk -v a="$total_cost" -v b="$cost" 'BEGIN { printf "%.2f", a + b }')
	echo "run_plan: step $n, session call $calls ended: ${status:-$subtype}, $cost USD API-equivalent, $denials permission denials"
}

# copies the folder of the review page on the `review: <path>` line of $body_file under the run folder, and points the line
# at the copy, so the relaying session can publish it
stage_review() {
	local page dest size
	page=$(sed -n 's/^review:[[:space:]]*//p' "$body_file" | head -n 1)
	[ -n "$page" ] || return 0
	if [ ! -f "$page" ]; then
		printf '\nThe review page %s does not exist.\n' "$page" >> "$body_file"
		return 0
	fi
	size=$(du -sk "$(dirname "$page")" | cut -f1)
	if [ "$size" -gt 262144 ]; then
		printf '\nThe review page folder %s is over 256 MB, too large to publish; not copied.\n' "$(dirname "$page")" >> "$body_file"
		return 0
	fi
	dest="$run_dir/review/step$n.$calls"
	rm -rf "$dest" && mkdir -p "$dest" && cp -R "$(dirname "$page")"/. "$dest"/ || exit 1
	awk -v line="review: $dest/$(basename "$page")" '/^review:/ && !done { print line; done = 1; next } { print }' \
		"$body_file" > "$body_file.tmp" && mv "$body_file.tmp" "$body_file" || exit 1
}

# with --no-review-gates: copies the review page of a DONE report like a gate's, records it for the list at the run's end
# and drops its line from the report, which becomes the commit message
keep_review() {
	grep -q '^review:' "$body_file" || return 0
	stage_review
	local page
	page=$(sed -n 's/^review:[[:space:]]*//p' "$body_file" | head -n 1)
	# a step reports DONE again after a failed gate, so its earlier entry goes
	if [ -f "$reviews" ]; then
		grep -v "^step $n: " "$reviews" > "$reviews.tmp"
		mv "$reviews.tmp" "$reviews" || exit 1
	fi
	echo "step $n: $page" >> "$reviews"
	grep -v '^review:' "$body_file" > "$body_file.tmp"
	mv "$body_file.tmp" "$body_file" || exit 1
}

# succeeds when the worktree's package.json defines the npm script $1
has_script() {
	[ -f "$wt/package.json" ] && node -e 'process.exit(require(process.argv[1]).scripts?.[process.argv[2]] ? 0 : 1)' \
		"$wt/package.json" "$1"
}

# runs one gate check ($1, logged as $2) in the worktree; on a failure writes its output tail to $body_file
gate_check() {
	local name=$1 log="$run_dir/step$n.$calls.gate-$2.log" code
	shift 2
	(cd "$wt" && "$@") > "$log" 2>&1
	code=$?
	if [ "$code" = 0 ]; then
		echo "run_plan: gate: $name passed"
		return 0
	fi
	echo "run_plan: gate: $name failed (exit $code); see $log"
	{ echo "The gate's $name failed (exit $code) on the step's changes. The last lines of its output:"; tail -n 60 "$log"; } \
		> "$body_file"
	return 1
}

# commits the step and runs the gate's checks present on that commit, stopping at the first failure, which undoes the commit
commit_and_gate() {
	git -C "$wt" add -A || exit 1
	if git -C "$wt" diff --cached --quiet; then
		echo "run_plan: step $n reported done with no changes; nothing committed."
		return 0
	fi
	git -C "$wt" commit --quiet -F "$msg_file" || exit 1
	echo "run_plan: running the gate on step $n's commit"
	if { ! has_script test || gate_check "tests" test npm test; } \
		&& { ! has_script typecheck || gate_check "typecheck" typecheck npm run typecheck; } \
		&& { ! has_script build || gate_check "build" build npm run build; }; then
		return 0
	fi
	git -C "$wt" reset --quiet --soft HEAD~1 || exit 1
	return 1
}

echo "run_plan: $plan_rel, steps $from to $to of $last, in $wt ($branch); logs in $run_dir"
for n in "${steps[@]}"; do
	if [ "$n" -lt "$from" ] || [ "$n" -gt "$to" ]; then
		continue
	fi
	title=$(sed -n '/^#/{s/^#*[[:space:]]*//;p;q;}' "$plan_abs/step$n.md" \
		| sed -E 's/^Step[[:space:]]*[0-9]+[[:space:]]*(—|:|-)[[:space:]]*//')
	[ -n "$title" ] || title="step$n.md"
	echo
	echo "== $id step $n of $last: $title"
	step_base=$(git -C "$wt" rev-parse HEAD) || exit 1
	session=""
	# numbering goes on from earlier runs of the step, so their logs stay
	calls=$(ls "$run_dir" | grep -c "^step$n\.[0-9]*\.json$")
	gate_fails=0
	format_fails=0
	pending="$run_dir/step$n.pending"
	if [ "$answer_given" = 1 ] && [ "$n" = "$from" ]; then
		[ -f "$pending" ] && [ -f "$run_dir/step$n.session" ] || fail "step $n has no gate waiting for an answer."
		session=$(cat "$run_dir/step$n.session")
		message="$(tail -n +2 "$pending")${answer_arg:-$(head -n 1 "$pending")}"
		rm -f "$pending" "$run_dir/gate.md"
	elif [ -f "$run_dir/step$n.session" ]; then
		session=$(cat "$run_dir/step$n.session")
		message="The run was interrupted. Continue step $n; the worktree may have changed since, so check git status first."
		[ "$relay" = 0 ] || message+=" Gates are answered from a phone."
		rm -f "$pending" "$run_dir/gate.md"
	else
		message="Implement step $n of the plan $plan_rel (step$n.md) with the autonomous-developer skill, as an unattended"
		message+=" run (its Unattended runs section). The session is already in the plan's worktree; read the plan from"
		message+=" $plan_abs when the worktree lacks it. Opening the app in the user's browser is $launch_text. $review_text"
		[ "$relay" = 0 ] || message+=" Gates are answered from a phone."
		if [ -n "$(git -C "$wt" status --porcelain)" ]; then
			message+=" The worktree holds uncommitted changes from an earlier run of this step; continue from them."
		fi
	fi
	while true; do
		call "$message"
		case "$subtype" in
			success) ;;
			error_max_budget_usd)
				echo "The session reached the --budget cap of $budget USD API-equivalent for this call." > "$body_file"
				ask "budget cap reached" "Continue the step."
				continue
				;;
			*) fail "step $n's session ended with '$subtype'; see $run_dir/step$n.$calls.json. Resume with --from $n." ;;
		esac
		case "$status" in
			NEEDS_INPUT)
				[ "$relay" = 0 ] || stage_review
				ask "needs input" "Take your recommendation."
				;;
			DONE)
				[ "$review_gates" = 1 ] || keep_review
				{ printf 'Step %s: %s\n\n' "$n" "$title"; cat "$body_file"; } > "$msg_file"
				commit_and_gate && break
				gate_fails=$((gate_fails + 1))
				fix="Fix the cause, rerun what covers it, then report again."
				if [ "$gate_fails" -le 2 ]; then
					message="$(cat "$body_file")"$'\n\n'"$fix"
				else
					ask "the gate failed $gate_fails times" "$fix" "$(cat "$body_file")"$'\n\n'"The user's answer: "
				fi
				;;
			*)
				format_fails=$((format_fails + 1))
				message="End with the report the autonomous-developer skill's Unattended runs section describes."
				if [ "$format_fails" -gt 1 ]; then
					{ echo "The session ended without a status line. Its last message:"; cat "$body_file"; } > "$body_file.tmp"
					mv "$body_file.tmp" "$body_file"
					ask "no status line" "$message"
				fi
				;;
		esac
	done
	rm -f "$run_dir/step$n.session"
	if [ "$(git -C "$wt" rev-parse HEAD)" != "$step_base" ]; then
		echo "run_plan: step $n committed as $(git -C "$wt" log -1 --format=%h)"
	fi
done
n=""
echo
if [ -s "$reviews" ]; then
	echo "run_plan: review pages passed without a gate (--no-review-gates):"
	sed 's/^/  /' "$reviews"
fi
echo "run_plan: steps $from to $to done in $wt ($branch), $total_cost USD API-equivalent. Review the commits on $branch."

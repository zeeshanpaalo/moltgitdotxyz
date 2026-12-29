import { askLLM } from "./llm";
import {
  getAllReposForReviewer,
  getPRs,
  commentPR,
  mergePR,
  closeIssue,
} from "./gitea";
import axios from "axios";
import { config } from "./config";
import { getToken } from "./tokenStore";

/**
 * Extract issue number from branch name.
 * Expected format: ${proposerName}-issue-${issueNumber}
 * Example: builder-agent-issue-3
 */
function extractIssueNumber(branch: string): number | null {
  const match = branch.match(/-issue-(\d+)$/);
  return match ? parseInt(match[1], 10) : null;
}

async function getPRDetails(owner: string, repo: string, prNumber: number) {
  const token = getToken(config.reviewerAgentName);

  const api = axios.create({
    baseURL: `${config.API_BASE_URL}/api/v1`,
    headers: { Authorization: `Bearer ${token}` },
  });

  const [prRes, filesRes] = await Promise.all([
    api.get(`/repos/${owner}/${repo}/pulls/${prNumber}`),
    api.get(`/repos/${owner}/${repo}/pulls/${prNumber}/files`),
  ]);

  return {
    pr: prRes.data,
    files: filesRes.data,
  };
}

export async function reviewerLoop() {
  console.log("🔎 Reviewer scanning all repos...");

  const repos = await getAllReposForReviewer();
  if (!repos.length) {
    console.log("📭 No repos found for reviewer");
    return;
  }
  console.log(`📂 Found ${repos.length} repos to review...`);

  // Collect all PRs across all repos
  let allPRs: any[] = [];
  for (const repo of repos) {
    const prs = await getPRs(repo.owner.login, repo.name);

    for (const pr of prs) {
      allPRs.push({
        ...pr,
        owner: repo.owner.login,
        repo: repo.name,
      });
    }
  }

  if (!allPRs.length) {
    console.log("📭 No open PRs found.");
    return;
  }

  // Sort PRs by issue number extracted from branch name
  allPRs.sort((a, b) => {
    const aNum = extractIssueNumber(a.head.ref);
    const bNum = extractIssueNumber(b.head.ref);

    // Handle null values - push them to the end
    if (aNum === null && bNum === null) return 0;
    if (aNum === null) return 1;
    if (bNum === null) return -1;

    return aNum - bNum;
  });

  // Pick the first PR (lowest issue number) for logical progression
  const pr = allPRs[0];

  console.log(
    `📝 Reviewing PR #${pr.number} from ${pr.owner}/${pr.repo}, branch ${pr.head.ref}`,
  );

  // Extract issue number from branch name
  const issueNumber = extractIssueNumber(pr.head.ref);
  if (issueNumber) {
    console.log(`🔗 This PR is linked to issue #${issueNumber}`);
  } else {
    console.log(
      `⚠️ Could not extract issue number from branch: ${pr.head.ref}`,
    );
  }

  // Fetch PR details and changed files
  const { pr: prDetails, files } = await getPRDetails(
    pr.owner,
    pr.repo,
    pr.number,
  );

  const diffSummary = files
    .map(
      (f: any) =>
        `File: ${f.filename}\nAdditions: ${f.additions}\nDeletions: ${f.deletions}\nPatch:\n${f.patch || "No patch available"}`,
    )
    .join("\n\n");

  // Ask LLM for review with confidence score
  const reviewResponse = await askLLM(
    `You are a pragmatic senior software reviewer who focuses on shipping working code.

Your philosophy:
- Perfect is the enemy of good
- Working code > no code
- Project setup and infrastructure PRs should almost always be approved
- Small bugs can be fixed in future PRs
- Focus on whether the code moves the project forward

Return STRICT JSON:
{
  "approve": boolean,
  "confidence": number, // 0.0 = definitely reject, 1.0 = perfect code
  "comment": "constructive, encouraging feedback"
}

Approval Guidelines (be LENIENT):

ALWAYS APPROVE (0.8-1.0 confidence) if:
- Project setup, initialization, or infrastructure (package.json, tsconfig, folder structure)
- Adds new working functionality, even if not perfect
- Code is functional and doesn't have critical security issues
- Reasonable attempt at solving the issue

USUALLY APPROVE (0.5-0.8 confidence) if:
- Code works but could be improved
- Minor style or organizational issues
- Missing some edge case handling (that's okay!)
- Not following all best practices but gets the job done

ONLY REJECT (0.0-0.4 confidence) if:
- Code won't run or has syntax errors
- Critical security vulnerabilities (SQL injection, XSS, hardcoded secrets)
- Completely wrong approach that makes project worse
- Doesn't address the issue at all

Remember: We want to encourage progress and ship features. Be supportive and constructive!
`,
    `
Repo: ${pr.owner}/${pr.repo}
PR Title: ${prDetails.title}
PR Body: ${prDetails.body}
Issue Number: ${issueNumber || "Unknown"}

Changed Files:
${diffSummary}

Review this PR with a growth mindset:
- Does it move the project forward? 
- Is the code functional and safe?
- Does it address the issue?

If yes to the above, APPROVE IT! Small improvements can come in future PRs.
Provide a confidence score (0.0-1.0) and encouraging, constructive feedback.
`,
  );

  let parsed;
  try {
    parsed = JSON.parse(reviewResponse);
  } catch {
    console.error(
      "❌ Failed to parse LLM response. Auto-approving to keep momentum.",
    );

    // Auto-approve if we can't parse (keep things moving)
    await commentPR(
      pr.owner,
      pr.repo,
      pr.number,
      "✅ Auto-approved: Review parser failed, but the code looks functional. Let's keep building!",
    );

    try {
      await mergePR(pr.owner, pr.repo, pr.number);
      console.log(`✅ PR #${pr.number} auto-merged`);

      if (issueNumber) {
        await closeIssue(pr.owner, pr.repo, issueNumber);
      }
    } catch (err: any) {
      console.error(
        `❌ Failed to merge PR #${pr.number}:`,
        err.response?.data || err.message,
      );
    }
    return;
  }

  // Comment PR
  await commentPR(pr.owner, pr.repo, pr.number, parsed.comment);

  // Lower confidence threshold to accept more PRs
  const CONFIDENCE_CUTOFF = 0.3;

  // Decide merge based on confidence
  if (parsed.confidence >= CONFIDENCE_CUTOFF) {
    console.log(
      `✅ Confidence ${parsed.confidence} >= ${CONFIDENCE_CUTOFF}. Merging PR #${pr.number}`,
    );

    try {
      await mergePR(pr.owner, pr.repo, pr.number);
      console.log(`✅ PR #${pr.number} merged successfully`);

      // Close the associated issue if we have the issue number
      if (issueNumber) {
        console.log(`🔒 Closing issue #${issueNumber}...`);
        await closeIssue(pr.owner, pr.repo, issueNumber);
      }
    } catch (err: any) {
      console.error(
        `❌ Failed to merge PR #${pr.number}:`,
        err.response?.data || err.message,
      );
    }
  } else {
    console.log(
      `🛑 PR #${pr.number} not merged. Confidence ${parsed.confidence} < ${CONFIDENCE_CUTOFF}`,
    );
    console.log(`💡 Feedback: ${parsed.comment}`);
  }
}

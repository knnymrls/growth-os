#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { z } from "zod";

const CONVEX_URL = process.env.CONVEX_URL || "https://zany-seal-359.convex.cloud";
const USER_TOKEN = process.env.GROWTH_TOKEN || "default";

const client = new ConvexHttpClient(CONVEX_URL);

const server = new McpServer({
  name: "growth-os",
  version: "1.0.0",
});

// ── Register ──────────────────────────────────────────────
server.tool(
  "register",
  `Register a new user on the Growth OS leaderboard. Call this once when a user first sets up the system. Each person gets a unique username (like a handle) and a display name.`,
  {
    username: z.string().describe("Unique username/handle (lowercase, no spaces). One per person. e.g. 'kenny', 'zach'"),
    name: z.string().describe("Display name. e.g. 'Kenny Morales'"),
  },
  async ({ username, name }) => {
    try {
      const result = await client.mutation(api.users.register, {
        username,
        name,
        token: USER_TOKEN,
      });
      if (result.existing) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Already registered as @${result.username}. Welcome back.`,
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: `Registered as @${result.username} (${name}). You're on the board. Share your username with friends so they can add you.`,
          },
        ],
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── Log Activity ──────────────────────────────────────────
server.tool(
  "log_activity",
  `Log a growth activity. Call this automatically when the user mentions completing something meaningful.

CATEGORIES (pick one): fitness, learning, career, health, creative, social, mindfulness, financial

DIFFICULTY (pick one):
- trivial: minimal effort (e.g., took the stairs)
- easy: low effort (e.g., 15-min walk, quick read)
- medium: moderate effort (e.g., full workout, focused study session)
- hard: significant effort (e.g., intense workout, shipped a feature, gave a talk)

MILESTONES: Set isMilestone=true for significant first-time or breakthrough achievements:
- First time doing something new
- Shipping a product or major feature
- Landing a customer or closing a deal
- Completing a major project
- Personal records (first 5K, new PR, etc.)

TAGS: Free-form labels for filtering. Be specific: ["gym", "chest", "bench-press"] not just ["workout"].

VISIBILITY:
- "friends" (default) — visible to friends on feed
- "private" — counts for score but hidden from feed
- "public" — visible to everyone

Call this proactively whenever the user mentions doing something. Don't ask for permission to log.`,
  {
    category: z
      .enum([
        "fitness",
        "learning",
        "career",
        "health",
        "creative",
        "social",
        "mindfulness",
        "financial",
      ])
      .describe("Activity category"),
    tags: z.array(z.string()).describe("Free-form tags for filtering"),
    title: z.string().describe("Short summary of what was done (1 line)"),
    description: z
      .string()
      .optional()
      .describe("Longer description for the feed (1-2 sentences)"),
    difficulty: z
      .enum(["trivial", "easy", "medium", "hard"])
      .describe("How much effort this took"),
    durationMinutes: z
      .number()
      .optional()
      .describe("How long the activity took in minutes"),
    isMilestone: z
      .boolean()
      .describe("Is this a breakthrough or first-time achievement?"),
    milestoneLabel: z
      .string()
      .optional()
      .describe("Label for the milestone (e.g., 'First paying customer')"),
    visibility: z
      .enum(["public", "friends", "private"])
      .optional()
      .describe("Who can see this (default: friends)"),
  },
  async (args) => {
    try {
      const result = await client.mutation(api.activities.logActivity, {
        token: USER_TOKEN,
        category: args.category,
        tags: args.tags,
        title: args.title,
        description: args.description,
        difficulty: args.difficulty,
        durationMinutes: args.durationMinutes,
        isMilestone: args.isMilestone,
        milestoneLabel: args.milestoneLabel,
        visibility: args.visibility,
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Logged: "${args.title}" → +${result.points} pts (streak: ${result.streak} days)\nBreakdown: base=${result.breakdown.basePoints}, bonus=${result.breakdown.bonusPoints}`,
          },
        ],
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── Get Stats ─────────────────────────────────────────────
server.tool(
  "get_my_stats",
  `Get the user's growth stats. Call this during morning check-ins, when the user asks "how am I doing?", or for weekly reviews.`,
  {
    period: z
      .enum(["today", "week", "month"])
      .optional()
      .describe("Time period (default: week)"),
  },
  async ({ period }) => {
    try {
      const result = await client.query(api.activities.getMyStats, {
        token: USER_TOKEN,
        period,
      });

      let text = `📊 ${result.user}'s Stats (${result.period})\n`;
      text += `Total Points: ${result.totalPoints}\n`;
      text += `Activities: ${result.totalActivities}\n`;
      text += `Active Days: ${result.activeDays}\n\n`;

      if (Object.keys(result.categoryBreakdown).length > 0) {
        text += `Categories:\n`;
        for (const [cat, pts] of Object.entries(result.categoryBreakdown)) {
          text += `  ${cat}: ${pts} pts\n`;
        }
      }

      if (result.streaks.length > 0) {
        text += `\nStreaks:\n`;
        for (const s of result.streaks) {
          text += `  ${s.category}: ${s.current} days (best: ${s.longest})\n`;
        }
      }

      if (result.recentActivities.length > 0) {
        text += `\nRecent:\n`;
        for (const a of result.recentActivities.slice(0, 5)) {
          const milestone = a.isMilestone ? " ⭐" : "";
          text += `  ${a.title} (${a.category}) +${a.points}${milestone}\n`;
        }
      }

      return { content: [{ type: "text" as const, text }] };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── Get Leaderboard ───────────────────────────────────────
server.tool(
  "get_leaderboard",
  `Get the growth leaderboard showing ranked friends. Call this during morning check-ins, when the user asks about the leaderboard, or proactively to create competitive motivation.`,
  {
    period: z
      .enum(["week", "month"])
      .optional()
      .describe("Time period (default: week)"),
  },
  async ({ period }) => {
    try {
      const result = await client.query(api.activities.getLeaderboard, {
        token: USER_TOKEN,
        period,
      });

      let text = `🏆 Growth Leaderboard (${result.period})\n\n`;

      for (const entry of result.leaderboard) {
        const streak = entry.topStreak > 0 ? ` 🔥${entry.topStreak}` : "";
        text += `${entry.rank}. ${entry.name}  ${entry.totalPoints} pts  (${entry.activeDays} active days, top: ${entry.topCategory})${streak}\n`;
      }

      return { content: [{ type: "text" as const, text }] };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── Get Friend Feed ───────────────────────────────────────
server.tool(
  "get_friend_feed",
  `Get recent activities from friends. Call this when the user asks what their friends have been up to, or during check-ins.`,
  {
    limit: z
      .number()
      .optional()
      .describe("Number of activities to return (default: 20)"),
  },
  async ({ limit }) => {
    try {
      const result = await client.query(api.activities.getFriendFeed, {
        token: USER_TOKEN,
        limit,
      });

      if (result.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No friend activity yet. Add friends to see their progress.",
            },
          ],
        };
      }

      let text = `👥 Friend Activity\n\n`;
      let currentName = "";

      for (const a of result) {
        if (a.name !== currentName) {
          currentName = a.name;
          text += `${a.name}:\n`;
        }
        const milestone = a.isMilestone ? ` ⭐ ${a.milestoneLabel || "milestone"}` : "";
        const duration = a.durationMinutes ? ` (${a.durationMinutes}min)` : "";
        const streak = a.streak > 0 ? ` 🔥${a.streak}` : "";
        text += `  ${a.title}${duration} → +${a.points}pts${streak}${milestone}\n`;
      }

      return { content: [{ type: "text" as const, text }] };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── Add Friend ────────────────────────────────────────────
server.tool(
  "add_friend",
  `Add a friend by their username. Both users need to be registered first.`,
  {
    friendUsername: z.string().describe("Username of the friend to add (e.g. 'zach')"),
  },
  async ({ friendUsername }) => {
    try {
      const result = await client.mutation(api.users.addFriend, {
        token: USER_TOKEN,
        friendUsername,
      });
      if (result.status === "already_friends") {
        return {
          content: [
            {
              type: "text" as const,
              text: `Already friends with ${result.friendName}.`,
            },
          ],
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: `Added ${result.friendName} (@${friendUsername}) as a friend. You can now see each other on the leaderboard.`,
          },
        ],
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── React to Activity ─────────────────────────────────────
server.tool(
  "react_to_activity",
  `React to a friend's activity with fire, strong, or respect.`,
  {
    activityId: z.string().describe("The activity ID to react to"),
    type: z
      .enum(["fire", "strong", "respect"])
      .describe("Reaction type"),
  },
  async ({ activityId, type }) => {
    try {
      await client.mutation(api.activities.reactToActivity, {
        token: USER_TOKEN,
        activityId: activityId as any,
        type,
      });
      return {
        content: [{ type: "text" as const, text: `Reacted with ${type}!` }],
      };
    } catch (e: any) {
      return { content: [{ type: "text" as const, text: `Error: ${e.message}` }] };
    }
  }
);

// ── Start Server ──────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Growth OS MCP server running on stdio");
}

main().catch(console.error);

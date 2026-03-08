import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { scoreActivity } from "./scoring";

function getTodayStr(offsetMs = 0): string {
  const d = new Date(Date.now() + offsetMs);
  return d.toISOString().split("T")[0];
}

function daysBetween(dateStr1: string, dateStr2: string): number {
  const d1 = new Date(dateStr1);
  const d2 = new Date(dateStr2);
  return Math.floor(Math.abs(d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
}

export const logActivity = mutation({
  args: {
    token: v.string(),
    category: v.string(),
    tags: v.array(v.string()),
    title: v.string(),
    description: v.optional(v.string()),
    difficulty: v.string(),
    durationMinutes: v.optional(v.number()),
    isMilestone: v.boolean(),
    milestoneLabel: v.optional(v.string()),
    visibility: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Get user
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) throw new Error("User not found. Register first.");

    const today = getTodayStr();

    // Get streak for this category
    const streak = await ctx.db
      .query("streaks")
      .withIndex("by_user_category", (q) =>
        q.eq("userId", user._id).eq("category", args.category)
      )
      .first();

    const currentStreak = streak?.currentStreak ?? 0;
    const lastActiveDate = streak?.lastActiveDate ?? "1970-01-01";
    const daysSinceLast = daysBetween(lastActiveDate, today);

    // Get daily points so far
    const dailyScore = await ctx.db
      .query("dailyScores")
      .withIndex("by_user_date", (q) => q.eq("userId", user._id).eq("date", today))
      .first();
    const dailyPointsSoFar = dailyScore?.totalPoints ?? 0;

    // Score the activity
    const score = scoreActivity({
      category: args.category,
      difficulty: args.difficulty,
      durationMinutes: args.durationMinutes,
      isMilestone: args.isMilestone,
      streakCount: currentStreak,
      daysSinceLastInCategory: daysSinceLast,
      dailyPointsSoFar,
    });

    // Save activity
    const activityId = await ctx.db.insert("activities", {
      userId: user._id,
      category: args.category,
      tags: args.tags,
      title: args.title,
      description: args.description,
      difficulty: args.difficulty,
      durationMinutes: args.durationMinutes,
      isMilestone: args.isMilestone,
      milestoneLabel: args.milestoneLabel,
      visibility: args.visibility ?? user.settings?.defaultVisibility ?? "friends",
      basePoints: score.basePoints,
      bonusPoints: score.bonusPoints,
      totalPoints: score.totalPoints,
      streakCount: currentStreak,
      createdAt: Date.now(),
    });

    // Update streak
    let newStreak = 1;
    if (streak) {
      if (lastActiveDate === today) {
        // Already logged in this category today, keep streak
        newStreak = currentStreak;
      } else if (daysSinceLast === 1) {
        // Consecutive day
        newStreak = currentStreak + 1;
      } else {
        // Streak broken
        newStreak = 1;
      }

      await ctx.db.patch(streak._id, {
        currentStreak: newStreak,
        longestStreak: Math.max(streak.longestStreak, newStreak),
        lastActiveDate: today,
      });
    } else {
      await ctx.db.insert("streaks", {
        userId: user._id,
        category: args.category,
        currentStreak: 1,
        longestStreak: 1,
        lastActiveDate: today,
      });
    }

    // Update daily score
    if (dailyScore) {
      const cats = (dailyScore.categories as Record<string, number>) ?? {};
      cats[args.category] = (cats[args.category] ?? 0) + score.totalPoints;

      const streaks = (dailyScore.streaks as Record<string, number>) ?? {};
      streaks[args.category] = newStreak;

      await ctx.db.patch(dailyScore._id, {
        totalPoints: dailyScore.totalPoints + score.totalPoints,
        activityCount: dailyScore.activityCount + 1,
        categories: cats,
        streaks: streaks,
      });
    } else {
      await ctx.db.insert("dailyScores", {
        userId: user._id,
        date: today,
        totalPoints: score.totalPoints,
        activityCount: 1,
        categories: { [args.category]: score.totalPoints },
        streaks: { [args.category]: newStreak },
      });
    }

    return {
      activityId,
      points: score.totalPoints,
      streak: newStreak,
      breakdown: score,
    };
  },
});

export const getMyStats = query({
  args: {
    token: v.string(),
    period: v.optional(v.string()), // today, week, month
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) throw new Error("User not found");

    const today = getTodayStr();
    const period = args.period ?? "week";

    // Calculate date range
    let startDate: string;
    if (period === "today") {
      startDate = today;
    } else if (period === "week") {
      const d = new Date(today);
      d.setDate(d.getDate() - 7);
      startDate = d.toISOString().split("T")[0];
    } else {
      const d = new Date(today);
      d.setDate(d.getDate() - 30);
      startDate = d.toISOString().split("T")[0];
    }

    // Get daily scores in range
    const scores = await ctx.db
      .query("dailyScores")
      .withIndex("by_user_date", (q) => q.eq("userId", user._id))
      .filter((q) => q.gte(q.field("date"), startDate))
      .collect();

    const totalPoints = scores.reduce((sum, s) => sum + s.totalPoints, 0);
    const totalActivities = scores.reduce((sum, s) => sum + s.activityCount, 0);
    const activeDays = scores.length;

    // Aggregate categories
    const categoryTotals: Record<string, number> = {};
    for (const s of scores) {
      const cats = s.categories as Record<string, number>;
      for (const [cat, pts] of Object.entries(cats)) {
        categoryTotals[cat] = (categoryTotals[cat] ?? 0) + pts;
      }
    }

    // Get all streaks
    const streaks = await ctx.db
      .query("streaks")
      .withIndex("by_user_category", (q) => q.eq("userId", user._id))
      .collect();

    // Get recent activities for display
    const recentActivities = await ctx.db
      .query("activities")
      .withIndex("by_user_date", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(10);

    return {
      user: user.name,
      period,
      totalPoints,
      totalActivities,
      activeDays,
      categoryBreakdown: categoryTotals,
      streaks: streaks.map((s) => ({
        category: s.category,
        current: s.currentStreak,
        longest: s.longestStreak,
      })),
      recentActivities: recentActivities.map((a) => ({
        title: a.title,
        category: a.category,
        points: a.totalPoints,
        streak: a.streakCount,
        isMilestone: a.isMilestone,
        time: a.createdAt,
      })),
    };
  },
});

export const getLeaderboard = query({
  args: {
    token: v.string(),
    period: v.optional(v.string()), // week, month
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) throw new Error("User not found");

    const period = args.period ?? "week";
    const today = getTodayStr();

    let startDate: string;
    if (period === "week") {
      const d = new Date(today);
      d.setDate(d.getDate() - 7);
      startDate = d.toISOString().split("T")[0];
    } else {
      const d = new Date(today);
      d.setDate(d.getDate() - 30);
      startDate = d.toISOString().split("T")[0];
    }

    // Get friends
    const friendships = await ctx.db
      .query("friendships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .filter((q) => q.eq(q.field("status"), "accepted"))
      .collect();

    const userIds = [user._id, ...friendships.map((f) => f.friendId)];

    // Get scores for all users in the period
    const leaderboard: Array<{
      name: string;
      totalPoints: number;
      activeDays: number;
      topCategory: string;
      topStreak: number;
    }> = [];

    for (const uid of userIds) {
      const u = await ctx.db.get(uid);
      if (!u) continue;

      const scores = await ctx.db
        .query("dailyScores")
        .withIndex("by_user_date", (q) => q.eq("userId", uid))
        .filter((q) => q.gte(q.field("date"), startDate))
        .collect();

      const totalPoints = scores.reduce((sum, s) => sum + s.totalPoints, 0);
      const activeDays = scores.length;

      // Find top category
      const catTotals: Record<string, number> = {};
      for (const s of scores) {
        const cats = s.categories as Record<string, number>;
        for (const [cat, pts] of Object.entries(cats)) {
          catTotals[cat] = (catTotals[cat] ?? 0) + pts;
        }
      }
      const topCategory =
        Object.entries(catTotals).sort(([, a], [, b]) => b - a)[0]?.[0] ?? "none";

      // Get top streak
      const streaks = await ctx.db
        .query("streaks")
        .withIndex("by_user_category", (q) => q.eq("userId", uid))
        .collect();
      const topStreak = Math.max(0, ...streaks.map((s) => s.currentStreak));

      leaderboard.push({
        name: u.name,
        totalPoints,
        activeDays,
        topCategory,
        topStreak,
      });
    }

    // Sort by total points descending
    leaderboard.sort((a, b) => b.totalPoints - a.totalPoints);

    return {
      period,
      leaderboard: leaderboard.map((entry, i) => ({
        rank: i + 1,
        ...entry,
      })),
    };
  },
});

export const getFriendFeed = query({
  args: {
    token: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) throw new Error("User not found");

    const limit = args.limit ?? 20;

    // Get friends
    const friendships = await ctx.db
      .query("friendships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .filter((q) => q.eq(q.field("status"), "accepted"))
      .collect();

    const friendIds = friendships.map((f) => f.friendId);

    // Get recent activities from all friends
    const allActivities: Array<{
      name: string;
      title: string;
      category: string;
      tags: string[];
      points: number;
      streak: number;
      isMilestone: boolean;
      milestoneLabel?: string;
      time: number;
      difficulty: string;
      durationMinutes?: number;
    }> = [];

    for (const fid of friendIds) {
      const friend = await ctx.db.get(fid);
      if (!friend) continue;

      const activities = await ctx.db
        .query("activities")
        .withIndex("by_user_date", (q) => q.eq("userId", fid))
        .order("desc")
        .take(limit);

      for (const a of activities) {
        if (a.visibility === "private") continue;
        allActivities.push({
          name: friend.name,
          title: a.title,
          category: a.category,
          tags: a.tags,
          points: a.totalPoints,
          streak: a.streakCount,
          isMilestone: a.isMilestone,
          milestoneLabel: a.milestoneLabel,
          time: a.createdAt,
          difficulty: a.difficulty,
          durationMinutes: a.durationMinutes,
        });
      }
    }

    // Sort by time descending
    allActivities.sort((a, b) => b.time - a.time);

    return allActivities.slice(0, limit);
  },
});

export const reactToActivity = mutation({
  args: {
    token: v.string(),
    activityId: v.id("activities"),
    type: v.string(), // fire, strong, respect
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) throw new Error("User not found");

    // Check if already reacted
    const existing = await ctx.db
      .query("reactions")
      .withIndex("by_user_activity", (q) =>
        q.eq("userId", user._id).eq("activityId", args.activityId)
      )
      .first();
    if (existing) return "already reacted";

    await ctx.db.insert("reactions", {
      userId: user._id,
      activityId: args.activityId,
      type: args.type,
      createdAt: Date.now(),
    });

    return "reacted";
  },
});

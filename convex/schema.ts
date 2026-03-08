import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    username: v.string(), // unique handle, one per person
    name: v.string(), // display name
    token: v.string(), // auth token from MCP env
    settings: v.optional(
      v.object({
        defaultVisibility: v.optional(
          v.union(v.literal("public"), v.literal("friends"), v.literal("private"))
        ),
        timezone: v.optional(v.string()),
      })
    ),
    createdAt: v.number(),
  })
    .index("by_token", ["token"])
    .index("by_name", ["name"])
    .index("by_username", ["username"]),

  activities: defineTable({
    userId: v.id("users"),
    category: v.string(), // fitness, learning, career, health, creative, social, mindfulness, financial
    tags: v.array(v.string()),
    title: v.string(),
    description: v.optional(v.string()),
    difficulty: v.string(), // trivial, easy, medium, hard
    durationMinutes: v.optional(v.number()),
    isMilestone: v.boolean(),
    milestoneLabel: v.optional(v.string()),
    visibility: v.string(), // public, friends, private
    // Server-computed
    basePoints: v.number(),
    bonusPoints: v.number(),
    totalPoints: v.number(),
    streakCount: v.number(), // streak at time of logging
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_date", ["userId", "createdAt"])
    .index("by_user_category", ["userId", "category"]),

  dailyScores: defineTable({
    userId: v.id("users"),
    date: v.string(), // YYYY-MM-DD
    totalPoints: v.number(),
    activityCount: v.number(),
    categories: v.any(), // { fitness: 30, learning: 20 }
    streaks: v.any(), // { fitness: 5, learning: 3 }
  })
    .index("by_user_date", ["userId", "date"])
    .index("by_date", ["date"]),

  friendships: defineTable({
    userId: v.id("users"),
    friendId: v.id("users"),
    status: v.string(), // pending, accepted
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_friend", ["friendId"])
    .index("by_pair", ["userId", "friendId"]),

  streaks: defineTable({
    userId: v.id("users"),
    category: v.string(),
    currentStreak: v.number(),
    longestStreak: v.number(),
    lastActiveDate: v.string(), // YYYY-MM-DD
  }).index("by_user_category", ["userId", "category"]),

  reactions: defineTable({
    userId: v.id("users"), // who reacted
    activityId: v.id("activities"),
    type: v.string(), // fire, strong, respect
    createdAt: v.number(),
  })
    .index("by_activity", ["activityId"])
    .index("by_user_activity", ["userId", "activityId"]),
});

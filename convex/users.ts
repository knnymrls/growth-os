import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const register = mutation({
  args: {
    username: v.string(),
    name: v.string(),
    token: v.string(),
  },
  handler: async (ctx, args) => {
    // Check if this token already has an account
    const existingToken = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();

    if (existingToken) {
      return { userId: existingToken._id, username: existingToken.username, existing: true };
    }

    // Check if username is taken
    const existingUsername = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", args.username.toLowerCase()))
      .first();

    if (existingUsername) {
      throw new Error(`Username "${args.username}" is already taken. Pick another one.`);
    }

    const userId = await ctx.db.insert("users", {
      username: args.username.toLowerCase(),
      name: args.name,
      token: args.token,
      settings: {
        defaultVisibility: "friends",
        timezone: "America/Chicago",
      },
      createdAt: Date.now(),
    });

    return { userId, username: args.username.toLowerCase(), existing: false };
  },
});

export const getByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
  },
});

export const getById = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.userId);
  },
});

export const addFriend = mutation({
  args: {
    token: v.string(),
    friendUsername: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) throw new Error("User not found");

    const friend = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", args.friendUsername.toLowerCase()))
      .first();
    if (!friend) throw new Error(`User "${args.friendUsername}" not found`);

    if (friend._id === user._id) throw new Error("Can't add yourself as a friend");

    // Check if friendship already exists
    const existing = await ctx.db
      .query("friendships")
      .withIndex("by_pair", (q) => q.eq("userId", user._id).eq("friendId", friend._id))
      .first();
    if (existing) return { status: "already_friends", friendName: friend.name };

    // Create bidirectional friendship
    await ctx.db.insert("friendships", {
      userId: user._id,
      friendId: friend._id,
      status: "accepted",
      createdAt: Date.now(),
    });

    await ctx.db.insert("friendships", {
      userId: friend._id,
      friendId: user._id,
      status: "accepted",
      createdAt: Date.now(),
    });

    return { status: "added", friendName: friend.name };
  },
});

export const getFriends = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (!user) return [];

    const friendships = await ctx.db
      .query("friendships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .filter((q) => q.eq(q.field("status"), "accepted"))
      .collect();

    const friends = await Promise.all(
      friendships.map(async (f) => {
        const friend = await ctx.db.get(f.friendId);
        return friend
          ? { id: friend._id, username: friend.username, name: friend.name }
          : null;
      })
    );

    return friends.filter(Boolean);
  },
});

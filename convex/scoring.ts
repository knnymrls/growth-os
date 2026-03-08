// Deterministic scoring engine — no AI, just math

export const CATEGORY_BASE: Record<string, number> = {
  fitness: 10,
  learning: 10,
  career: 12,
  health: 8,
  creative: 10,
  social: 6,
  mindfulness: 8,
  financial: 8,
};

export const DIFFICULTY_MULT: Record<string, number> = {
  trivial: 0.3,
  easy: 0.7,
  medium: 1.0,
  hard: 1.5,
};

// Streak bonus thresholds
const STREAK_BONUSES: [number, number][] = [
  [3, 5],
  [7, 10],
  [14, 20],
  [30, 40],
  [60, 60],
  [90, 80],
];

const DURATION_BONUS_PER_15MIN = 2;
const DURATION_BONUS_CAP = 16;
const MILESTONE_BONUS = 25;
const COMEBACK_MULTIPLIER = 1.5; // haven't done this category in 7+ days
const DAILY_CAP = 100;

export function scoreActivity(input: {
  category: string;
  difficulty: string;
  durationMinutes?: number;
  isMilestone: boolean;
  streakCount: number;
  daysSinceLastInCategory: number;
  dailyPointsSoFar: number;
}): { basePoints: number; bonusPoints: number; totalPoints: number } {
  // Base points from category
  const categoryBase = CATEGORY_BASE[input.category] ?? 8;
  const diffMult = DIFFICULTY_MULT[input.difficulty] ?? 1.0;

  let basePoints = Math.round(categoryBase * diffMult);

  // Comeback bonus — reward returning to neglected areas
  if (input.daysSinceLastInCategory >= 7) {
    basePoints = Math.round(basePoints * COMEBACK_MULTIPLIER);
  }

  // Duration bonus
  let durationBonus = 0;
  if (input.durationMinutes && input.durationMinutes > 0) {
    durationBonus = Math.min(
      Math.floor(input.durationMinutes / 15) * DURATION_BONUS_PER_15MIN,
      DURATION_BONUS_CAP
    );
  }

  // Streak bonus
  let streakBonus = 0;
  for (const [threshold, bonus] of STREAK_BONUSES) {
    if (input.streakCount >= threshold) {
      streakBonus = bonus;
    }
  }

  // Milestone bonus
  const milestoneBonus = input.isMilestone ? MILESTONE_BONUS : 0;

  const bonusPoints = durationBonus + streakBonus + milestoneBonus;
  let totalPoints = basePoints + bonusPoints;

  // Apply daily cap
  const remaining = DAILY_CAP - input.dailyPointsSoFar;
  totalPoints = Math.min(totalPoints, Math.max(remaining, 0));

  return { basePoints, bonusPoints, totalPoints };
}

export function getStreakBonus(streakCount: number): number {
  let bonus = 0;
  for (const [threshold, b] of STREAK_BONUSES) {
    if (streakCount >= threshold) {
      bonus = b;
    }
  }
  return bonus;
}

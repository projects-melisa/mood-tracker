// The check-in model, from the research in RESEARCH.md:
// - a 5-point mood scale with faces (Daylio): fast, two taps;
// - optional energy, which with mood places you in a quadrant of the circumplex model
//   (Russell 1980), the basis of the Mood Meter used by How We Feel;
// - emotion words filtered by quadrant (naming a feeling: affect labeling);
// - activity tags ("associations" in Apple's State of Mind), used for insights.

export type Mood = 1 | 2 | 3 | 4 | 5;
export type Energy = 1 | 2 | 3; // low, medium, high

export const MOODS: { value: Mood; key: string; face: string; color: string }[] = [
  { value: 1, key: "awful", face: "😣", color: "var(--m1)" },
  { value: 2, key: "bad", face: "😕", color: "var(--m2)" },
  { value: 3, key: "okay", face: "😐", color: "var(--m3)" },
  { value: 4, key: "good", face: "🙂", color: "var(--m4)" },
  { value: 5, key: "great", face: "😄", color: "var(--m5)" },
];
export const moodOf = (v: number) => MOODS[Math.min(5, Math.max(1, Math.round(v))) - 1];

export type Quadrant = "yellow" | "green" | "red" | "blue";

// Mood Meter quadrants: pleasant + high energy = yellow, pleasant + low = green,
// unpleasant + high = red, unpleasant + low = blue.
export const EMOTIONS: Record<Quadrant, string[]> = {
  yellow: ["excited", "joyful", "proud", "inspired", "energized", "hopeful", "playful", "confident", "motivated", "amused"],
  green: ["calm", "content", "relaxed", "grateful", "peaceful", "relieved", "safe", "loved", "cozy", "satisfied"],
  red: ["anxious", "stressed", "angry", "frustrated", "overwhelmed", "irritated", "nervous", "worried", "jealous", "restless"],
  blue: ["sad", "tired", "lonely", "bored", "disappointed", "drained", "hopeless", "numb", "guilty", "down"],
};

export function quadrants(mood: Mood | null, energy: Energy | null): Quadrant[] {
  const pleasant = mood === null ? null : mood >= 4 ? true : mood <= 2 ? false : null;
  const high = energy === null || energy === 2 ? null : energy === 3;
  const qs: Quadrant[] = [];
  for (const q of ["yellow", "green", "red", "blue"] as Quadrant[]) {
    const qp = q === "yellow" || q === "green";
    const qh = q === "yellow" || q === "red";
    if ((pleasant === null || pleasant === qp) && (high === null || high === qh)) qs.push(q);
  }
  return qs;
}

export const quadrantOf = (emotion: string) =>
  (Object.keys(EMOTIONS) as Quadrant[]).find((q) => EMOTIONS[q].includes(emotion));

/**
 * Which set of ideas fits a saved check-in: "red" (unpleasant, high energy), "blue" (unpleasant, low energy), or null.
 * The feelings the person named decide first; without any, a low mood decides, with high energy meaning red.
 */
export function strategyQuadrant(mood: Mood, energy: Energy | null, emotions: string[]): "red" | "blue" | null {
  const count = (q: Quadrant) => emotions.filter((e) => quadrantOf(e) === q).length;
  const red = count("red"), blue = count("blue");
  if (red + blue > 0) return red >= blue ? "red" : "blue";
  if (mood <= 2) return energy === 3 ? "red" : "blue";
  return null;
}

export type Tag = { id: string; label: string; icon: string; group: string };

export const DEFAULT_TAGS: Tag[] = [
  { id: "sleep-good", label: "slept well", icon: "😴", group: "health" },
  { id: "sleep-bad", label: "slept badly", icon: "🥱", group: "health" },
  { id: "exercise", label: "exercise", icon: "🏃", group: "health" },
  { id: "outdoors", label: "outdoors", icon: "🌳", group: "health" },
  { id: "ate-well", label: "ate well", icon: "🥗", group: "health" },
  { id: "sick", label: "sick", icon: "🤒", group: "health" },
  { id: "work", label: "work", icon: "💼", group: "life" },
  { id: "study", label: "study", icon: "📚", group: "life" },
  { id: "chores", label: "chores", icon: "🧹", group: "life" },
  { id: "family", label: "family", icon: "🏠", group: "people" },
  { id: "friends", label: "friends", icon: "🫂", group: "people" },
  { id: "partner", label: "partner", icon: "❤️", group: "people" },
  { id: "alone", label: "time alone", icon: "🧘", group: "people" },
  { id: "hobby", label: "hobby", icon: "🎨", group: "fun" },
  { id: "music", label: "music", icon: "🎧", group: "fun" },
  { id: "reading", label: "reading", icon: "📖", group: "fun" },
  { id: "gaming", label: "gaming", icon: "🎮", group: "fun" },
  { id: "social-media", label: "social media", icon: "📱", group: "habits" },
  { id: "caffeine", label: "caffeine", icon: "☕", group: "habits" },
  { id: "alcohol", label: "alcohol", icon: "🍷", group: "habits" },
  { id: "meditation", label: "meditation", icon: "🪷", group: "habits" },
  { id: "prayer", label: "prayer", icon: "🤲", group: "habits" },
];

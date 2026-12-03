import type { Mood } from "../moods";

/**
 * The five mood faces, drawn by hand in ink on a disc of the mood's dye (replacing the system emoji, which looked different on
 * every phone). Decorative: whatever shows a face also shows the mood word.
 */
const FEATURES: Record<Mood, string> = {
  // squeezed eyes, a deep frown
  1: "M12.5 15.5l3.5 2-3.5 2M27.5 15.5l-3.5 2 3.5 2M13.5 29.5q6.5-6 13 0",
  // dot eyes under brows raised in the middle, a small frown
  2: "M12.5 15.2l4-1.8M27.5 15.2l-4-1.8M15 19v.01M25 19v.01M14.5 28.4q5.5-3.6 11 0",
  // dot eyes, a level mouth
  3: "M15 17.6v.01M25 17.6v.01M14.5 26.5h11",
  // dot eyes, a gentle smile
  4: "M15 17.4v.01M25 17.4v.01M13.8 24.6q6.2 5.2 12.4 0",
  // eyes closed in a smile, a wide open laugh
  5: "M12 18q3-3.6 6 0M22 18q3-3.6 6 0",
};

export function MoodMark({ mood, size = 40 }: { mood: Mood; size?: number }) {
  return (
    <svg className="mood-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="20" r="18.5" className="mood-disc" />
      <path d={FEATURES[mood]} className="mood-ink" />
      {mood === 5 && <path d="M12.8 23.4h14.4q-1.2 7.4-7.2 7.4t-7.2-7.4z" className="mood-ink fill" />}
    </svg>
  );
}

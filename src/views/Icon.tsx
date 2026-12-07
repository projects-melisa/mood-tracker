/** The app's small stroke icons, drawn in the same 24px grid and stroke as the tab bar. Decorative: the control carries the name. */
const PATHS = {
  back: "M15 18l-6-6 6-6",
  forward: "M9 18l6-6-6-6",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 7.5v.01",
  check: "M5 12.5l4.5 4.5L19 7",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  // The iOS Share symbol and "Add to Home Screen" symbol, so the steps match what the person sees in Safari.
  share: "M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1",
  plusSquare: "M5 4h14v16H5zM12 8v8M8 12h8",
  // The browser menu button (⋮) on Android.
  menu: "M12 4.5v1M12 11.5v1M12 18.5v1",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

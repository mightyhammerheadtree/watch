// The last input the user touched. Keyboard users get focus put back where
// they were (on the games item after Escape, on a heart after hearting moves
// its game); a mouse user's view is never scrolled or refocused for them.
let modality: "keyboard" | "pointer" = "pointer";
let tracking = false;

export function trackModality(): void {
  if (tracking || typeof document === "undefined") return;
  tracking = true;
  document.addEventListener(
    "keydown",
    (event) => {
      if (!event.metaKey && !event.ctrlKey && !event.altKey) modality = "keyboard";
    },
    true,
  );
  document.addEventListener("pointerdown", () => (modality = "pointer"), true);
}

/** The user is driving with the keyboard (decides whether focus is worth restoring). */
export const usingKeyboard = (): boolean => modality === "keyboard";

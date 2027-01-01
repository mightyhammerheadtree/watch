// Christmas mode's Santa hat, worn by the breeze logo. A decoration, not an
// icon, so it is drawn here rather than coming from the Discord sprite. Fixed
// reds and whites, with a faint edge on the white so it reads on light too.
export function SantaHat({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 20" aria-hidden="true" focusable="false">
      <path fill="#d62f2f" d="M4 15C5 8 9.5 2.5 15.5 3c3.4.3 5.6 2.6 6 6.4-1.7-.8-3.3-.2-3.8 1.5L18 15Z" />
      <path fill="#a51f24" d="M15.5 3c3.4.3 5.6 2.6 6 6.4-1.7-.8-3.3-.2-3.8 1.5L18 15h-2.5l.6-4.6C16.6 7.4 17 5 15.5 3Z" />
      <rect x="1.5" y="13.5" width="19" height="5.5" rx="2.75" fill="#f7f7f5" stroke="rgba(0,0,0,.18)" strokeWidth=".6" />
      <circle cx="21" cy="10.5" r="2.5" fill="#f7f7f5" stroke="rgba(0,0,0,.18)" strokeWidth=".6" />
    </svg>
  );
}

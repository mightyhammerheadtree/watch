import { Icon } from "../../ui/Icon";

// Same invite as the legacy nav's Discord button.
const DISCORD_INVITE = "https://discord.gg/6VDYQNR6fW";

const CREDITS = [
  { name: "Mercury Workshop", role: "Web proxy engine" },
  { name: "TMDB", role: "Movie & TV metadata" },
  { name: "HugeIcons", role: "Icon set" },
  { name: "Monochrome", role: "Music" },
];

export function CreditsSection() {
  return (
    <div className="settings-credits">
      <p className="settings-credits-heading">breeze</p>
      <p className="settings-credits-desc">
        built by <a href="https://x8r.dev" target="_blank" rel="noopener">x8rr</a>
      </p>
      <div className="settings-credits-list">
        {CREDITS.map((credit) => (
          <div key={credit.name} className="settings-credits-item">
            <span className="settings-credits-name">{credit.name}</span>
            <span className="settings-credits-role">{credit.role}</span>
          </div>
        ))}
      </div>
      <a className="settings-credits-join sl-press squish" href={DISCORD_INVITE} target="_blank" rel="noopener">
        <Icon name="discord" size={20} />
        <span>Join our Discord</span>
      </a>
    </div>
  );
}

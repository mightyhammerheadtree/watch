// The announcement banner: a 40px bar at the top of the page for what the
// owner put in announcements.json. Dismissing remembers the banner's id, so a
// new banner shows again. The browser and the players hide it.
import { IconButton } from "../ui/IconButton";
import { usePresence } from "../ui/motion";
import { useAnnouncements } from "./useAnnouncements";
import "./announce-banner.css";

export function AnnounceBanner() {
  const { data, bannerVisible, dismissBanner } = useAnnouncements();
  const { mounted, closing } = usePresence(bannerVisible);
  // Dismissing only remembers the id; the banner stays in the data, so its
  // text is there for the exit.
  const banner = data?.banner ?? null;
  if (!mounted || !banner) return null;

  return (
    <div className={`announce${closing ? " is-closing" : ""}`} role="region" aria-label="Announcement" inert={closing}>
      <div className="announce-clip">
        <div className="announce-bar">
          <p className="announce-text">
            {banner.text}
            {banner.link && (
              <>
                {" "}
                <a className="announce-link" href={banner.link.href} target="_blank" rel="noopener noreferrer">
                  {banner.link.text}
                </a>
              </>
            )}
          </p>
          <IconButton icon="x" label="Dismiss announcement" size="sm" iconSize={16} className="announce-close" onClick={dismissBanner} />
        </div>
      </div>
    </div>
  );
}

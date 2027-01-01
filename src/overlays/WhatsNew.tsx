// What's new: the entries of assets/json/announcements.json in a dialog. The
// newest starts open; the rest are one click away, so a long history does not
// bury what changed last. Opening it marks the newest entry seen.
import { useEffect, useId, useState } from "react";
import { useAnnouncements } from "../app/useAnnouncements";
import { formatAnnounceDate, type AnnounceEntry } from "../lib/announcements";
import { setWhatsNew, useUi } from "../stores/ui";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import "./whats-new.css";

function Entry({ entry, fresh, open, onToggle }: { entry: AnnounceEntry; fresh: boolean; open: boolean; onToggle: () => void }) {
  const bodyId = useId();
  const date = formatAnnounceDate(entry.date);
  return (
    <article className={`whatsnew-entry${open ? " is-open" : ""}`}>
      <button type="button" className="whatsnew-toggle sl" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="whatsnew-titles">
          <span className="whatsnew-entry-title">{entry.heading}</span>
          {fresh && <span className="whatsnew-badge">new</span>}
        </span>
        <span className="whatsnew-meta">
          {date && <span className="whatsnew-date">{date}</span>}
          <Icon name="chevron-down" size={16} className="whatsnew-chevron" />
        </span>
      </button>
      {/* Height animates through grid rows (0fr -> 1fr), which needs no measuring.
          Closed, the body is inert so its link is not a tab stop. */}
      <div className="whatsnew-body" id={bodyId} inert={!open}>
        <div className="whatsnew-body-inner">
          {entry.version && entry.title && <p className="whatsnew-summary">{entry.title}</p>}
          {entry.items.length > 0 && (
            <ul className="whatsnew-items">
              {entry.items.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          )}
          {entry.link && (
            <a className="whatsnew-link" href={entry.link.href} target="_blank" rel="noopener noreferrer">
              {entry.link.text}
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

function EntryList({ entries, fresh }: { entries: AnnounceEntry[]; fresh: Set<string> }) {
  const [openIds, setOpenIds] = useState(() => new Set(entries.slice(0, 1).map((entry) => entry.id)));
  if (!entries.length) return <p className="whatsnew-empty">nothing new yet.</p>;
  return (
    <div className="whatsnew-list">
      {entries.map((entry) => (
        <Entry
          key={entry.id}
          entry={entry}
          fresh={fresh.has(entry.id)}
          open={openIds.has(entry.id)}
          onToggle={() =>
            setOpenIds((previous) => {
              const next = new Set(previous);
              if (!next.delete(entry.id)) next.add(entry.id);
              return next;
            })
          }
        />
      ))}
    </div>
  );
}

export function WhatsNew() {
  const open = useUi((state) => state.whatsNewOpen);
  const { data, unseen, markSeen } = useAnnouncements();

  // Which entries get the "new" badge is fixed when the dialog opens: marking
  // them seen must not take the badges away from under the visitor.
  const [fresh, setFresh] = useState<Set<string> | null>(null);
  // Reset when it opens again, not when it closes: the exit still shows them.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFresh(null);
  }
  if (open && data && !fresh) setFresh(new Set(unseen.map((entry) => entry.id)));

  // Seen once opened, so the dot clears and the window does not come back.
  useEffect(() => {
    if (open && fresh) markSeen();
  }, [open, fresh, markSeen]);

  return (
    <Dialog open={open} onClose={() => setWhatsNew(false)} title="what’s new" width={520}>
      {data ? <EntryList entries={data.entries} fresh={fresh ?? new Set()} /> : <p className="whatsnew-empty">nothing new yet.</p>}
    </Dialog>
  );
}

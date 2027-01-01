// Catches a lazy page that fails to load or crashes, most often a tab left open
// across a deploy whose chunk names are gone, so the rest of breeze stays up.
// Pages behind it run bare (no island), so it offers home as well as a reload.
import { Component, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { navigate } from "./router";
import "./lazy-boundary.css";

export class LazyBoundary extends Component<{ what: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="lazy-failed" role="alert">
        <Icon name="triangle-alert" size={36} />
        <h2>{this.props.what} couldn't load</h2>
        <p>breeze may have updated since this tab was opened. Reloading gets the latest version.</p>
        <div className="lazy-failed-actions">
          <Button variant="primary" icon="rotate-cw" onClick={() => location.reload()}>
            Reload
          </Button>
          <Button icon="house" onClick={() => navigate({ name: "home" })}>
            Home
          </Button>
        </div>
      </div>
    );
  }
}

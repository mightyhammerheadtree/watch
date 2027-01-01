// How to get into Roblox through the proxy, over roblox.com when the island
// opens it. Password sign-in is what the proxy cannot get through; the
// one-time code by email can, and Play on roblox.com then opens the game in
// /blox/ (pages/browser/blox.ts). A pasted .ROBLOSECURITY cookie skips the
// sign-in altogether (pages/browser/roblox-signin.ts).
import { useState, type FormEvent } from "react";
import { signInWithCookie } from "../pages/browser/roblox-signin";
import { setRobloxGuide, useUi } from "../stores/ui";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import "./roblox-guide.css";

function CookieSignIn({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const failure = await signInWithCookie(value);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setValue("");
    onDone();
  };

  return (
    <details className="roblox-guide-cookie">
      <summary>Sign in with your .ROBLOSECURITY cookie instead</summary>
      <form onSubmit={submit}>
        <p>
          In a browser where you are signed in to roblox.com, open DevTools → Application → Cookies → https://www.roblox.com and copy
          the value of <code>.ROBLOSECURITY</code>. It stays in this browser. Anyone with it can use your account, so never share it.
        </p>
        <input
          type="password"
          className="roblox-guide-input"
          aria-label=".ROBLOSECURITY"
          placeholder="_|WARNING:-DO-NOT-SHARE-THIS…"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError("");
          }}
        />
        {error && (
          <p className="roblox-guide-error" role="alert">
            {error}
          </p>
        )}
        <Button variant="primary" type="submit" disabled={busy || !value.trim()}>
          {busy ? "signing in…" : "sign in"}
        </Button>
      </form>
    </details>
  );
}

export function RobloxGuide() {
  const open = useUi((state) => state.robloxGuideOpen);
  const close = () => setRobloxGuide(false);
  return (
    <Dialog open={open} onClose={close} title="playing roblox" width={440}>
      <ol className="roblox-guide-steps">
        <li>
          <strong>Sign In:</strong> Use “Email me a One Time Code” to sign in, and if you get a CAPTCHA, use Audio mode.
        </li>
        <li>
          <strong>2FA:</strong> Click more options, and then click “Email”
        </li>
        <li><strong>Start Playing: </strong>Join any game and have fun!</li>
        <li className="warning-text"><strong>Important:</strong> Using Webblox has a very low chance that your account will receive a warning for using a modified client. Please proceed with caution.</li>
      </ol>
      <CookieSignIn onDone={close} />
      <div className="roblox-guide-actions">
        <Button variant="primary" onClick={close}>
          got it
        </Button>
      </div>
    </Dialog>
  );
}

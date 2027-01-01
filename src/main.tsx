import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { startLoaderLink } from "./lib/loader";
import { installStaticApi } from "./lib/static-api";
import { config } from "./lib/globals";
import { settingsStore } from "./stores/settings";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/interaction.css";

// On a copy of the loader mirror: the reload offer when its worker has a newer
// build, and the Settings wisp for the worker's own fetches. Before the first
// render, because the worker can say so while this page is still loading: its
// messages wait only until the document has loaded, then go to whoever listens.
startLoaderLink({ wisp: () => settingsStore.get().wispServer, onSettingsChange: (listener) => settingsStore.subscribe(listener) });

// Static build: answer /api/… in the browser (assets/js/b.config.js routes
// those fetches here). Before first render so early page loads are covered.
if (config().static) installStaticApi();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

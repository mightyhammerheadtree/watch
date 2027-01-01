import { resetForTests as resetDocument } from "../app/useDocumentBehaviours";
import { resetForTests as resetRouter } from "../app/router";
import { resetForTests as resetBackground } from "../lib/background";
import { resetForTests as resetBrowser } from "../pages/browser/store";
import { resetForTests as resetAnnouncements } from "../stores/announcements";
import { resetForTests as resetLibrary } from "../stores/library";
import { resetForTests as resetSettings } from "../stores/settings";
import { resetForTests as resetUi } from "../stores/ui";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // Stores read storage when created, so rebuild them from the cleared storage.
  resetSettings();
  resetAnnouncements();
  resetLibrary();
  resetUi();
  resetBackground();
  resetBrowser();
  resetRouter();
  resetDocument();
});

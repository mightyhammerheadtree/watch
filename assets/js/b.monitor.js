// Report a small, bounded sample of uncaught client failures to the same-origin
// production server. Reporting must never throw or interfere with the app.

(function () {
  const endpoint = () => window.breezeApi("/api/client-errors");
  const maxReports = 5;
  let sent = 0;

  function report(source, error, fallbackMessage = "") {
    if (sent >= maxReports) return;
    sent += 1;
    const payload = JSON.stringify({
      source,
      message: error?.message || fallbackMessage || String(error || "unknown error"),
      stack: error?.stack || "",
      url: location.href,
      userAgent: navigator.userAgent,
    });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(endpoint(), new Blob([payload], { type: "application/json" }));
      } else {
        fetch(endpoint(), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // Monitoring cannot become another application failure.
    }
  }

  window.addEventListener("error", (event) => {
    report("window.error", event.error, event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    report("unhandledrejection", event.reason);
  });
})();

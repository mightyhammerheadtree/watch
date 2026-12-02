/**
 * b-anime central ad configuration — all ads disabled by default.
 */
(function (root) {
  const ADS_CONFIG = {
    enabled: false,
    cooldownSeconds: 180,
    getCooldownSeconds() { return 180; },
    getSmartlinkUrl() { return null; },
    getHomeScriptSrc() { return null; },
    getWatchScriptSrc() { return null; },
    getServerAdUrl() { return null; },
    getDownloadAdUrl() { return null; }
  };
  root.__BANIME_ADS_CONFIG__ = ADS_CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);

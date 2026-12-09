/**
 * analytics.js
 * One place to record product events. There's no analytics service wired up
 * yet, so events go to:
 *   - window.dataLayer (if a tag manager adds one later),
 *   - a "lp:analytics" DOM event (for tests or a future integration),
 *   - window.__lpEvents (last 100, for debugging).
 *
 *   Analytics.track("invite_tapped", { sessionId, inviteeId, source, rank })
 */
(function () {
    function track(event, props = {}) {
        const entry = { event, ...props, at: new Date().toISOString() };
        try {
            if (Array.isArray(window.dataLayer)) window.dataLayer.push(entry);
            (window.__lpEvents = window.__lpEvents || []).push(entry);
            if (window.__lpEvents.length > 100) window.__lpEvents.shift();
            window.dispatchEvent(new CustomEvent("lp:analytics", { detail: entry }));
        } catch (e) { /* never break the page for analytics */ }
    }
    window.Analytics = { track };
})();

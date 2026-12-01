/**
 * host-nudges.js
 * Day grouping for the index.html events list. Copy lives in js/host-content.js.
 *
 *   HostNudges.groupByDay(sessions)  → [{ date, sessions }], one per day with sessions
 *   HostNudges.dayHeaderHtml(date)
 *   HostNudges.noMatchHtml()  "No events match your filters."
 */
(function () {
    const C = window.HostContent;
    const esc = v => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    // "YYYY-MM-DD" → local midnight (new Date("YYYY-MM-DD") would be UTC).
    function parseDay(iso) {
        const [y, m, d] = iso.split("-").map(Number);
        return new Date(y, m - 1, d);
    }

    function dateLocale() {
        const lang = window.getSiteLanguage ? window.getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    }

    function groupByDay(sessions) {
        const byDay = new Map();
        sessions.forEach(s => {
            if (!byDay.has(s.date)) byDay.set(s.date, []);
            byDay.get(s.date).push(s);
        });
        return [...byDay.keys()].sort().map(date => ({ date, sessions: byDay.get(date) }));
    }

    function dayHeaderHtml(date) {
        const label = parseDay(date).toLocaleDateString(dateLocale(), { weekday: "short", month: "short", day: "numeric" });
        return `<h2 class="hn-day">${esc(label)}</h2>`;
    }

    // Empty state for the events list. The old "Host Anything, Anytime!" card
    // moved into the Host sheet (js/host-slots.js, the + in the bottom bar).
    function noMatchHtml() {
        return `<p class="hn-nomatch">${esc(C.NUDGE.noMatch)}</p>`;
    }

    window.HostNudges = { groupByDay, dayHeaderHtml, noMatchHtml };
})();

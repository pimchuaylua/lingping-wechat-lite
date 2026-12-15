/**
 * full-host-strip.js
 * "Host a new session and invite friends." strip under a full session card
 * (Community page only). Join Waitlist stays the card's main action.
 *
 *   FullHostStrip.shouldShow(s, userId) → boolean
 *   FullHostStrip.html(s, { isOnline, userId }) → strip markup ("" when hidden)
 *   FullHostStrip.formUrl(s, { isOnline }) → pre-filled Bring an Idea URL
 *
 * Bring an Idea (add-event.html) reads: lang, levels (comma list), type
 * (online | offline), levelId (city, in person), date (YYYY-MM-DD), tz.
 */
(function () {
    const FORM = "add-event.html";

    function tr(key, fallback, vars) {
        let text = typeof t === "function" ? t(key) : "";
        if (!text || text === key) text = fallback;
        return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function hostIds(s) {
        const ids = (s.hosts || []).map(h => (typeof h === "string" ? h : h?._id)).filter(Boolean);
        return ids.concat(s.hostIds || []);
    }

    function isOpenSlot(s) {
        if (window.HostSlots && typeof HostSlots.isOpenSlot === "function") return HostSlots.isOpenSlot(s);
        return !hostIds(s).length;
    }

    function shouldShow(s, userId) {
        if (!s || s.isFull !== true || s.canceledAt) return false;
        const status = s.myStatus || "none";
        if (status !== "none" && status !== "waitlisted") return false; // booked / hosting
        if (userId && hostIds(s).includes(userId)) return false;
        const start = new Date(s.startTimeISO || s.startTime).getTime();
        if (!Number.isFinite(start) || start <= Date.now()) return false;
        return !isOpenSlot(s);
    }

    // { en: ["intermediate", "native"], ... } in the session's order.
    function languageLevels(s) {
        const out = new Map();
        (s.languages || []).forEach(l => {
            if (!l?.language) return;
            if (!out.has(l.language)) out.set(l.language, []);
            if (l.proficiencyLevel && !out.get(l.language).includes(l.proficiencyLevel)) out.get(l.language).push(l.proficiencyLevel);
        });
        return out;
    }

    function formUrl(s, { isOnline } = {}) {
        const p = new URLSearchParams();
        const langs = languageLevels(s);
        const [lang] = langs.keys();
        if (lang) {
            p.set("lang", lang);
            if (langs.get(lang).length) p.set("levels", langs.get(lang).join(","));
        }
        const online = isOnline || s.type === "online";
        p.set("type", online ? "online" : "offline");
        if (!online && s.levelId) p.set("levelId", s.levelId);
        if (s.date) p.set("date", s.date);
        const tz = online ? (s.tz || Intl.DateTimeFormat().resolvedOptions().timeZone) : (s.tz || s.timezone);
        if (tz) p.set("tz", tz);
        return `${FORM}?${p.toString()}`;
    }

    function languageName(s) {
        const [lang] = languageLevels(s).keys();
        if (!lang) return "";
        const meta = (s.options?.languages || []).find(l => l.value === lang);
        const label = meta?.label || lang;
        return typeof translatedLangLabel === "function" ? translatedLangLabel(lang, label) : label;
    }

    const ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><line x1="12" y1="8.5" x2="12" y2="15.5"/><line x1="8.5" y1="12" x2="15.5" y2="12"/></svg>`;

    function html(s, { isOnline, userId } = {}) {
        if (!shouldShow(s, userId)) return "";
        const target = formUrl(s, { isOnline });
        const href = userId ? target : `login.html?returnUrl=${encodeURIComponent(new URL(target, location.href).href)}`;
        const lang = languageName(s);
        const langs = languageLevels(s);
        const [code] = langs.keys();
        const aria = lang
            ? tr("fhsAria", "Host your own {language} session and invite friends", { language: lang })
            : tr("fhsAriaGeneric", "Host your own session and invite friends");
        return `
            <div class="fhs">
                <span class="fhs-icon">${ICON}</span>
                <div class="fhs-text">
                    <p class="fhs-title">${esc(tr("fhsTitle", "Host a new session and invite friends."))}</p>
                    <p class="fhs-sub">${esc(tr("fhsSub", "Bring a topic you're curious about. Hear what others think."))}</p>
                </div>
                <a class="fhs-btn" href="${esc(href)}" aria-label="${esc(aria)}" data-fhs-session="${esc(s.id || s._id || "")}" data-fhs-lang="${esc(code || "")}" data-fhs-level="${esc(code ? langs.get(code).join(",") : "")}">${esc(tr("fhsButton", "Host a session"))}</a>
            </div>`;
    }

    // Card tap handlers skip ".fhs-btn" (index.html), so the link just navigates.
    document.addEventListener("click", e => {
        const a = e.target.closest && e.target.closest(".fhs-btn");
        if (!a || !window.Analytics) return;
        Analytics.track("full_card_host_clicked", {
            sessionId: a.dataset.fhsSession,
            language: a.dataset.fhsLang || null,
            level: a.dataset.fhsLevel || null
        });
    }, true);

    window.FullHostStrip = { shouldShow, html, formUrl };
})();

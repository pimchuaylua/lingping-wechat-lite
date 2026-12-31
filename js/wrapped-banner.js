/**
 * wrapped-banner.js: "your year in conversations is ready" on the Events tab
 * of home (index.html), above the "How was …?" card.
 *
 *   WrappedBanner.load()  fills #wrappedBanner, or leaves it hidden.
 *                         Resolves to true when it shows. When it doesn't, or once
 *                         it's dismissed, js/host-banner.js takes this place.
 *
 * Only for logged-in members with a 2026 Wrapped, until 15 Jan 2027 (Bangkok).
 * ✕ hides it for good for that member on this device. The menu link stays.
 */
(function () {
    const END = Date.parse("2027-01-16T00:00:00+07:00");
    const dismissKey = userId => `lp_wrapped2026_dismissed:${userId}`;

    const CLOSE = `<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
    const sparkle = (cls, color) => `<svg class="wb-sparkle ${cls}" viewBox="-20 -20 40 40" aria-hidden="true" focusable="false"><path d="M0,-18 Q2,-2 18,0 Q2,2 0,18 Q-2,2 -18,0 Q-2,-2 0,-18Z" fill="${color}"/></svg>`;

    function html(doc) {
        const { esc } = Wrapped;
        const s = Wrapped.strings(doc.locale);
        const talks = doc.joined + doc.hosted;
        const cities = (doc.cities || []).filter(c => c.name !== "Online").length;
        // The small picture is an example card with made-up names.
        const preview = `/assets/wrapped-preview-${doc.locale === "zh-CN" ? "zh" : "en"}.webp`;
        return `
            <div class="wb-pic" aria-hidden="true">
                <img src="${preview}" alt="" width="66" height="117">
                ${sparkle("wb-sparkle--1", "#C98A12")}${sparkle("wb-sparkle--2", "#2C74B3")}${sparkle("wb-sparkle--3", "#D2453A")}
            </div>
            <div class="wb-text">
                <p class="wb-label">${esc(s.label)}</p>
                <h2 class="wb-title" id="wbTitle"><span class="wb-wide">${esc(s.headline(doc.displayName))}</span><span class="wb-narrow">${esc(s.headlineShort)}</span></h2>
                <p class="wb-teaser"><span class="wb-wide">${esc(s.teaser(talks, doc.friendsMet, cities))}</span><span class="wb-narrow">${esc(s.teaserShort(talks, doc.friendsMet))}</span></p>
            </div>
            <a class="btn-primary wb-btn" href="/wrapped/">${esc(s.see)}</a>
            <button type="button" class="wb-close" aria-label="${esc(s.dismiss)}">${CLOSE}</button>`;
    }

    async function load() {
        const el = document.getElementById("wrappedBanner");
        const userId = localStorage.getItem("userId");
        if (!el || !userId || Date.now() >= END || localStorage.getItem(dismissKey(userId))) return false;

        const { doc } = await Wrapped.load();
        if (!doc) return false;
        el.innerHTML = html(doc);
        el.lang = doc.locale;
        el.hidden = false;
        Wrapped.track("wrapped_banner_shown");
        el.querySelector(".wb-btn").addEventListener("click", () => Wrapped.track("wrapped_banner_open"));
        el.querySelector(".wb-close").addEventListener("click", () => {
            localStorage.setItem(dismissKey(userId), "1");
            el.hidden = true;
            el.innerHTML = "";
            Wrapped.track("wrapped_banner_dismissed");
            HostBanner.load();
        });
        return true;
    }

    window.WrappedBanner = { load };
})();

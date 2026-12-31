/**
 * host-banner.js: "Make exploring the world possible, wherever you are." on the
 * Events tab of home, in the place of the 2026 Wrapped banner. Never both:
 * index.html loads it only when Wrapped doesn't show (js/wrapped-banner.js).
 *
 *   HostBanner.load()  fills and shows #hostBanner
 *
 * The "i" opens the content of the page before payment, to read only: nothing
 * to tick, and it never touches the member's "I agree".
 */
(function () {
    const INFO = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11.500v5M12 7.500v.01"/></svg>`;

    // "Join 5, host 1. (i)": the icon never leaves the last word.
    function ruleHtml() {
        const { esc, tr } = HostSlots;
        const text = tr("ehJoin5"), cut = text.lastIndexOf(" ") + 1;
        return `${esc(text.slice(0, cut))}<span class="eh-banner-last">${esc(text.slice(cut))}<button type="button" class="eh-info" aria-haspopup="dialog" aria-label="${esc(tr("ehInfoLabel"))}">${INFO}</button></span>`;
    }

    function openInfo(trigger) {
        const { esc, tr, icon } = HostSlots;
        HostSlots.openSheet(`
            <div class="eh-panel-close"><button type="button" class="eh-back" data-hs-close aria-label="${esc(tr("hsClose"))}">${icon("close", 20, 2)}</button></div>
            ${LearnAndHost.html({ titleId: "hsSheetTitle", level: 2 })}
            <p class="eh-agree-line">${esc(tr("ehAgreeLine"))}</p>`, trigger, "eh-panel");
    }

    function load() {
        const el = document.getElementById("hostBanner");
        if (!el) return;
        const { esc, tr } = HostSlots;
        el.innerHTML = `
            <h2 class="eh-banner-title" id="hostBannerTitle">${esc(tr("ehBannerTitle"))}</h2>
            <img class="eh-banner-pic" src="assets/everyone-hosts.svg" alt="" width="76" height="57">
            <p class="eh-banner-sub">
                <span>${esc(tr("ehLedByMembers"))}</span>
                <span>${esc(tr("ehEveryone"))}</span>
                <strong>${ruleHtml()}</strong>
            </p>
            <button type="button" class="eh-btn eh-banner-btn" aria-haspopup="dialog">${esc(tr("ehHostSession"))}</button>`;
        el.querySelector(".eh-info").addEventListener("click", e => {
            HostingEvents.track("host_info_opened");
            openInfo(e.currentTarget);
        });
        el.querySelector(".eh-banner-btn").addEventListener("click", e => {
            HostingEvents.setSource("banner");
            HostingEvents.track("host_banner_clicked");
            HostSlots.openHostSheet(e.currentTarget);
        });
        el.hidden = false;
    }

    window.HostBanner = { load };
})();

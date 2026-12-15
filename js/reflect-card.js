/**
 * reflect-card.js: "How was {session}?" card at the top of home (index.html).
 *
 *   ReflectCard.load()  GET /session-feedback/pending → first item into #reflectCard
 *
 * Logged in only. Nothing pending (or the endpoint is off) → no card, no gap.
 * Each star opens reflect.html?sessionId=…&rating=N&source=home.
 * ✕ → POST /session-feedback/dismiss; that session's card never comes back.
 */
(function () {
    function tr(key, en, vars) {
        let s = typeof t === "function" ? t(key) : "";
        if (!s || s === key) s = en;
        return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function locale() {
        const lang = window.getSiteLanguage ? getSiteLanguage() : "en";
        return lang === "zh" ? "zh-CN" : lang === "th" ? "th-TH" : "en-US";
    }

    function track(event, props) {
        if (window.Analytics && typeof Analytics.track === "function") Analytics.track(event, props);
    }

    // "Today" / "Yesterday" / "Mon, Dec 7", in the viewer's time zone.
    function whenLabel(iso) {
        const d = new Date(iso);
        if (!Number.isFinite(d.getTime())) return "";
        const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
        const diff = Math.round((day(new Date()) - day(d)) / 864e5);
        if (diff <= 0) return tr("rcToday", "Today");
        if (diff === 1) return tr("rcYesterday", "Yesterday");
        return d.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" });
    }

    const TINTS = ["#F7B267", "#F6D7B0", "#CFE3F7", "#D6EBD3", "#E9D6F2", "#F8D3D0"];
    function avatar(name, pic) {
        if (pic) return `<img class="rc-av" src="${esc(pic)}" alt="" width="38" height="38">`;
        const n = (name || "").trim();
        const letter = (Array.from(n)[0] || "?").toUpperCase();
        return `<span class="rc-av" style="background:${TINTS[(n.codePointAt(0) || 0) % TINTS.length]}" aria-hidden="true">${esc(letter)}</span>`;
    }

    const STAR = `<svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8l2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 16.83 6.5 19.72l1.05-6.12L3.1 9.27l6.15-.9z" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    const CLOSE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

    function html(item) {
        const when = whenLabel(item.endTime);
        const meta = item.hostName ? tr("rcWithHost", "{when} with {name}", { when, name: item.hostName }) : when;
        const stars = [1, 2, 3, 4, 5].map(n => {
            const href = `reflect.html?sessionId=${encodeURIComponent(item.sessionId)}&rating=${n}&source=home`;
            const aria = n === 1 ? tr("rcStarAria1", "Rate it 1 star") : tr("rcStarAriaN", "Rate it {n} stars", { n });
            return `<a class="rc-star" href="${esc(href)}" data-rate="${n}" aria-label="${esc(aria)}">${STAR}</a>`;
        }).join("");
        return `
            <div class="rc-top">
                ${avatar(item.hostName, item.hostPic)}
                <div class="rc-head">
                    <p class="rc-when">${esc(meta)}</p>
                    <h2 class="rc-title" id="rcTitle">${esc(tr("rcHowWas", "How was {title}?", { title: item.title || "" }))}</h2>
                </div>
                <button type="button" class="rc-close" aria-label="${esc(tr("rcNotNow", "Not now"))}">${CLOSE}</button>
            </div>
            <div class="rc-stars">${stars}</div>
            <p class="rc-foot">${esc(tr("rcFoot", "Rate it, thank someone, note what you learned · 1 min"))}</p>`;
    }

    async function load() {
        const el = document.getElementById("reflectCard");
        if (!el) return;
        const userId = localStorage.getItem("userId");
        if (!userId) { el.hidden = true; el.innerHTML = ""; return; }

        const { BASE_URL, API_KEY } = window.CONFIG;
        let item = null;
        try {
            const res = await fetch(`${BASE_URL}/session-feedback/pending?userId=${encodeURIComponent(userId)}`, { headers: { "X-API-KEY": API_KEY } });
            if (res.ok) item = ((await res.json())?.data || [])[0] || null;
        } catch (e) { /* no card */ }

        if (!item) { el.hidden = true; el.innerHTML = ""; return; }
        el.innerHTML = html(item);
        el.hidden = false;
        track("reflect_card_shown", { sessionId: item.sessionId });

        el.querySelectorAll(".rc-star").forEach(a => {
            a.addEventListener("click", () => track("reflect_card_star", { sessionId: item.sessionId, rating: Number(a.dataset.rate) }));
            // Hover / focus fills the stars up to this one.
            const fill = n => el.querySelectorAll(".rc-star").forEach(s => s.classList.toggle("on", Number(s.dataset.rate) <= n));
            a.addEventListener("mouseenter", () => fill(Number(a.dataset.rate)));
            a.addEventListener("focus", () => fill(Number(a.dataset.rate)));
            a.addEventListener("mouseleave", () => fill(0));
            a.addEventListener("blur", () => fill(0));
        });

        el.querySelector(".rc-close").addEventListener("click", () => {
            // Gone at once; the dismiss is fire and forget.
            el.hidden = true;
            el.innerHTML = "";
            track("reflect_card_dismissed", { sessionId: item.sessionId });
            fetch(`${BASE_URL}/session-feedback/dismiss`, {
                method: "POST",
                headers: { "X-API-KEY": API_KEY, "Content-Type": "application/json" },
                body: JSON.stringify({ sessionId: item.sessionId, userId })
            }).catch(() => {});
        });
    }

    // Back from reflect.html (bfcache): the session they just rated drops off.
    window.addEventListener("pageshow", e => { if (e.persisted) load(); });

    window.ReflectCard = { load };
})();

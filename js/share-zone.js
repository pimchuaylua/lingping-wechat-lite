/**
 * share-zone.js
 * "Where are your friends?" Before Share sends the invite text, the person sharing
 * picks the friends' country, and the date and time in the message are written in
 * that country's time zone.
 *
 *   ShareZone.pick(session)  → Promise<{ tz, place } | null>   null = closed the sheet
 *   ShareZone.when(session, zone, locale?) → { date, time, zoneName }  ("Thu, Dec 10", "7:30–8:30 PM", "Japan time, GMT+9")
 *
 * Needs js/utils.js (zone names). The last pick is remembered on this device (lp_shareZone).
 */
(function () {
    const STORE_KEY = "lp_shareZone";

    // Where Lingping members' friends usually are. place = the name in "{place} time, GMT+7".
    const COUNTRIES = [
        { id: "TH", flag: "🇹🇭", tz: "Asia/Bangkok", en: "Thailand", zh: "泰国", th: "ไทย" },
        { id: "CN", flag: "🇨🇳", tz: "Asia/Shanghai", en: "China", zh: "中国", th: "จีน" },
        { id: "HK", flag: "🇭🇰", tz: "Asia/Hong_Kong", en: "Hong Kong", zh: "香港", th: "ฮ่องกง" },
        { id: "TW", flag: "🇹🇼", tz: "Asia/Taipei", en: "Taiwan", zh: "台湾", th: "ไต้หวัน" },
        { id: "SG", flag: "🇸🇬", tz: "Asia/Singapore", en: "Singapore", zh: "新加坡", th: "สิงคโปร์" },
        { id: "MY", flag: "🇲🇾", tz: "Asia/Kuala_Lumpur", en: "Malaysia", zh: "马来西亚", th: "มาเลเซีย" },
        { id: "VN", flag: "🇻🇳", tz: "Asia/Ho_Chi_Minh", en: "Vietnam", zh: "越南", th: "เวียดนาม" },
        { id: "ID", flag: "🇮🇩", tz: "Asia/Jakarta", en: "Indonesia (Jakarta)", zh: "印度尼西亚（雅加达）", th: "อินโดนีเซีย (จาการ์ตา)" },
        { id: "PH", flag: "🇵🇭", tz: "Asia/Manila", en: "Philippines", zh: "菲律宾", th: "ฟิลิปปินส์" },
        { id: "JP", flag: "🇯🇵", tz: "Asia/Tokyo", en: "Japan", zh: "日本", th: "ญี่ปุ่น" },
        { id: "KR", flag: "🇰🇷", tz: "Asia/Seoul", en: "South Korea", zh: "韩国", th: "เกาหลีใต้" },
        { id: "IN", flag: "🇮🇳", tz: "Asia/Kolkata", en: "India", zh: "印度", th: "อินเดีย" },
        { id: "AU", flag: "🇦🇺", tz: "Australia/Sydney", en: "Australia (Sydney)", zh: "澳大利亚（悉尼）", th: "ออสเตรเลีย (ซิดนีย์)" },
        { id: "GB", flag: "🇬🇧", tz: "Europe/London", en: "United Kingdom", zh: "英国", th: "สหราชอาณาจักร" },
        { id: "DE", flag: "🇩🇪", tz: "Europe/Berlin", en: "Germany", zh: "德国", th: "เยอรมนี" },
        { id: "FR", flag: "🇫🇷", tz: "Europe/Paris", en: "France", zh: "法国", th: "ฝรั่งเศส" },
        { id: "US-E", flag: "🇺🇸", tz: "America/New_York", en: "US (East)", zh: "美国（东部）", th: "สหรัฐฯ (ฝั่งตะวันออก)" },
        { id: "US-W", flag: "🇺🇸", tz: "America/Los_Angeles", en: "US (West)", zh: "美国（西部）", th: "สหรัฐฯ (ฝั่งตะวันตก)" }
    ];

    const lang = () => (window.getSiteLanguage ? window.getSiteLanguage() : "en");
    const siteLocale = () => (lang() === "zh" ? "zh-CN" : lang() === "th" ? "th-TH" : "en-US");
    const nameOf = c => c[lang()] || c.en;
    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    function tr(key, fallback) {
        if (typeof window.t !== "function") return fallback;
        const v = window.t(key);
        return v && v !== key ? v : fallback;
    }

    function storeGet() { try { return localStorage.getItem(STORE_KEY); } catch (e) { return null; } }
    function storeSet(v) { try { localStorage.setItem(STORE_KEY, v); } catch (e) { } }

    // The session's own zone: the city's for in person, this device's for online.
    function sessionZone(s) {
        const tz = (window.Utils && Utils.sessionTimeZone(s)) || (window.Utils ? Utils.getUserTimeZone() : "Asia/Bangkok");
        return tz || "Asia/Bangkok";
    }

    // Date, time range and zone name of the session in `zone` ({ tz, place }).
    function when(s, zone, locale) {
        const loc = locale || siteLocale();
        const tz = zone?.tz || sessionZone(s);
        const start = new Date(s.startTimeISO || s.startTime);
        const end = new Date(start.getTime() + (s.durationMins || 60) * 60000);
        const date = new Intl.DateTimeFormat(loc, { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(start);
        let time;
        if (loc !== "en-US") {
            const f = d => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
            time = `${f(start)}–${f(end)}`;
        } else {
            const f = d => {
                const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(d);
                const g = type => p.find(x => x.type === type)?.value || "";
                return { t: `${g("hour")}:${g("minute")}`, ap: g("dayPeriod").toUpperCase() };
            };
            const a = f(start), b = f(end);
            time = a.ap === b.ap ? `${a.t}–${b.t} ${b.ap}` : `${a.t} ${a.ap}–${b.t} ${b.ap}`;
        }
        const zoneName = zone?.place && window.Utils
            ? Utils.getTimeZoneName(tz, zone.place)
            : (window.Utils ? Utils.sessionZoneName(s) : tz);
        return { date, time, zoneName };
    }

    /* ---------------- the sheet ---------------- */

    const CSS = `
.sz-overlay { position: fixed; inset: 0; z-index: 3000; background: rgba(20, 18, 14, .45); display: flex; align-items: flex-end; justify-content: center; }
.sz-sheet { width: 100%; max-width: 480px; max-height: 86vh; display: flex; flex-direction: column; background: #fff; border-radius: 20px 20px 0 0; padding: 18px 16px calc(12px + env(safe-area-inset-bottom)); box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif; color: #1F1B16; }
@media (min-width: 600px) { .sz-overlay { align-items: center; } .sz-sheet { border-radius: 20px; } }
.sz-head { display: flex; align-items: flex-start; gap: 12px; }
.sz-title { margin: 0; font-size: 17px; font-weight: 700; line-height: 1.3; flex: 1; }
.sz-sub { margin: 4px 0 12px; font-size: 13px; line-height: 1.45; color: #6B645A; }
.sz-close { flex: none; width: 36px; height: 36px; border: 0; border-radius: 50%; background: #F4F1EA; color: #1F1B16; font-size: 18px; line-height: 1; cursor: pointer; }
.sz-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.sz-item + .sz-item { border-top: 1px solid #F0EBE0; }
.sz-btn { width: 100%; display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 6px; border: 0; background: none; text-align: left; font: inherit; color: inherit; cursor: pointer; border-radius: 12px; }
.sz-btn:hover, .sz-btn:focus-visible { background: #FAF7F1; outline: none; }
.sz-btn:focus-visible { box-shadow: 0 0 0 2px #2F5BEA inset; }
.sz-flag { font-size: 22px; width: 28px; text-align: center; flex: none; }
.sz-text { flex: 1; min-width: 0; }
.sz-name { display: block; font-size: 15px; font-weight: 600; }
.sz-time { display: block; margin-top: 2px; font-size: 13px; color: #6B645A; }
.sz-tag { flex: none; font-size: 12px; font-weight: 600; color: #2347C9; background: #EEF3FF; border-radius: 999px; padding: 3px 8px; }
`;

    function addCss() {
        if (document.getElementById("szCss")) return;
        const st = document.createElement("style");
        st.id = "szCss";
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    let open = null; // { overlay, resolve, lastFocus }

    function close(result) {
        if (!open) return;
        const { overlay, resolve, lastFocus, onKey } = open;
        open = null;
        document.removeEventListener("keydown", onKey, true);
        overlay.remove();
        if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
        resolve(result);
    }

    function pick(s) {
        if (open) close(null);
        addCss();
        const ownTz = sessionZone(s);
        const last = storeGet();
        const preview = tz => { const w = when(s, { tz }); return `${w.date} · ${w.time}`; };

        const rows = COUNTRIES.map(c => {
            const tags = [];
            if (c.id === last) tags.push(tr("szLastUsed", "Last used"));
            else if (c.tz === ownTz) tags.push(tr("szSessionTime", "Session's time"));
            return `
                <li class="sz-item">
                    <button type="button" class="sz-btn" data-zone="${esc(c.id)}">
                        <span class="sz-flag" aria-hidden="true">${c.flag}</span>
                        <span class="sz-text"><span class="sz-name">${esc(nameOf(c))}</span><span class="sz-time">${esc(preview(c.tz))}</span></span>
                        ${tags.map(t => `<span class="sz-tag">${esc(t)}</span>`).join("")}
                    </button>
                </li>`;
        });
        // The last pick first, then the country that matches the session, then the rest.
        const order = COUNTRIES.map((c, i) => ({ c, i, rank: c.id === last ? 0 : c.tz === ownTz ? 1 : 2 }))
            .sort((a, b) => a.rank - b.rank || a.i - b.i);

        const overlay = document.createElement("div");
        overlay.className = "sz-overlay";
        overlay.innerHTML = `
            <div class="sz-sheet" role="dialog" aria-modal="true" aria-labelledby="szTitle" aria-describedby="szSub">
                <div class="sz-head">
                    <h2 class="sz-title" id="szTitle">${esc(tr("szTitle", "Where are your friends?"))}</h2>
                    <button type="button" class="sz-close" aria-label="${esc(tr("close", "Close"))}">✕</button>
                </div>
                <p class="sz-sub" id="szSub">${esc(tr("szSub", "We'll write the date and time in their time zone."))}</p>
                <ul class="sz-list">${order.map(o => rows[o.i]).join("")}</ul>
            </div>`;
        document.body.appendChild(overlay);

        return new Promise(resolve => {
            const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(null); } };
            open = { overlay, resolve, lastFocus: document.activeElement, onKey };
            document.addEventListener("keydown", onKey, true);
            overlay.addEventListener("click", e => {
                if (e.target === overlay || e.target.closest(".sz-close")) return close(null);
                const btn = e.target.closest("[data-zone]");
                if (!btn) return;
                const c = COUNTRIES.find(x => x.id === btn.dataset.zone);
                storeSet(c.id);
                window.Analytics && Analytics.track("share_zone_picked", { country: c.id, sessionId: s._id || s.id });
                close({ tz: c.tz, place: nameOf(c) });
            });
            overlay.querySelector(".sz-btn")?.focus();
        });
    }

    window.ShareZone = { pick, when, COUNTRIES };
})();

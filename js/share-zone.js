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
        { id: "TH", keys: "thai siam bangkok chiang mai phuket", flag: "🇹🇭", tz: "Asia/Bangkok", en: "Thailand", zh: "泰国", th: "ไทย" },
        { id: "CN", keys: "prc mainland beijing shanghai chengdu guangzhou 大陆 内地", flag: "🇨🇳", tz: "Asia/Shanghai", en: "China", zh: "中国", th: "จีน" },
        { id: "HK", keys: "hk 香港", flag: "🇭🇰", tz: "Asia/Hong_Kong", en: "Hong Kong", zh: "香港", th: "ฮ่องกง" },
        { id: "TW", keys: "taipei roc 臺灣", flag: "🇹🇼", tz: "Asia/Taipei", en: "Taiwan", zh: "台湾", th: "ไต้หวัน" },
        { id: "SG", keys: "sg", flag: "🇸🇬", tz: "Asia/Singapore", en: "Singapore", zh: "新加坡", th: "สิงคโปร์" },
        { id: "MY", keys: "kuala lumpur kl", flag: "🇲🇾", tz: "Asia/Kuala_Lumpur", en: "Malaysia", zh: "马来西亚", th: "มาเลเซีย" },
        { id: "VN", keys: "viet nam hanoi saigon ho chi minh", flag: "🇻🇳", tz: "Asia/Ho_Chi_Minh", en: "Vietnam", zh: "越南", th: "เวียดนาม" },
        { id: "ID", keys: "jakarta bali indo", flag: "🇮🇩", tz: "Asia/Jakarta", en: "Indonesia (Jakarta)", zh: "印度尼西亚（雅加达）", th: "อินโดนีเซีย (จาการ์ตา)" },
        { id: "PH", keys: "manila filipino pinoy", flag: "🇵🇭", tz: "Asia/Manila", en: "Philippines", zh: "菲律宾", th: "ฟิลิปปินส์" },
        { id: "JP", keys: "nippon tokyo osaka", flag: "🇯🇵", tz: "Asia/Tokyo", en: "Japan", zh: "日本", th: "ญี่ปุ่น" },
        { id: "KR", keys: "korea seoul 한국", flag: "🇰🇷", tz: "Asia/Seoul", en: "South Korea", zh: "韩国", th: "เกาหลีใต้" },
        { id: "IN", keys: "delhi mumbai bangalore", flag: "🇮🇳", tz: "Asia/Kolkata", en: "India", zh: "印度", th: "อินเดีย" },
        { id: "AU", keys: "australia sydney melbourne aus", flag: "🇦🇺", tz: "Australia/Sydney", en: "Australia (Sydney)", zh: "澳大利亚（悉尼）", th: "ออสเตรเลีย (ซิดนีย์)" },
        { id: "GB", keys: "uk england britain london scotland 英国", flag: "🇬🇧", tz: "Europe/London", en: "United Kingdom", zh: "英国", th: "สหราชอาณาจักร" },
        { id: "DE", keys: "deutschland berlin munich", flag: "🇩🇪", tz: "Europe/Berlin", en: "Germany", zh: "德国", th: "เยอรมนี" },
        { id: "FR", keys: "paris", flag: "🇫🇷", tz: "Europe/Paris", en: "France", zh: "法国", th: "ฝรั่งเศส" },
        { id: "US-E", keys: "usa america united states new york boston miami east coast est", flag: "🇺🇸", tz: "America/New_York", en: "US (East)", zh: "美国（东部）", th: "สหรัฐฯ (ฝั่งตะวันออก)" },
        { id: "US-W", keys: "usa america united states los angeles la san francisco seattle west coast pst california", flag: "🇺🇸", tz: "America/Los_Angeles", en: "US (West)", zh: "美国（西部）", th: "สหรัฐฯ (ฝั่งตะวันตก)" }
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
.sz-search { position: relative; margin: 0 0 8px; }
.sz-search input { width: 100%; box-sizing: border-box; height: 44px; padding: 0 14px 0 40px; border: 1px solid #E4DED3; border-radius: 12px; background: #FAF7F1; font: inherit; font-size: 16px; color: inherit; }
.sz-search input:focus { outline: none; border-color: #2F5BEA; background: #fff; box-shadow: 0 0 0 3px rgba(47, 91, 234, .12); }
.sz-search svg { position: absolute; left: 13px; top: 50%; transform: translateY(-50%); color: #8A8378; pointer-events: none; }
.sz-empty { margin: 14px 6px; font-size: 14px; color: #6B645A; }
.sz-item[hidden] { display: none; }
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

    // Lowercase, no accents: "Việt" matches "viet".
    const norm = v => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const searchText = c => norm([c.en, c.zh, c.th, c.id, c.keys].join(" "));
    // Every typed word has to start a word in the country's names ("us west", "new y").
    function matches(text, q) {
        const words = text.split(/[\s()（）,]+/).filter(Boolean);
        return q.split(/\s+/).filter(Boolean).every(part => words.some(w => w.startsWith(part)) || text.includes(part) && /[^\x00-\x7f]/.test(part));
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
                <li class="sz-item" data-search="${esc(searchText(c))}">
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
                <div class="sz-search" role="search">
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    <input type="search" id="szSearch" autocomplete="off" enterkeyhint="go" maxlength="40"
                        aria-label="${esc(tr("szSearchLabel", "Search countries"))}" aria-controls="szList"
                        placeholder="${esc(tr("szSearchPh", "Type a country"))}">
                </div>
                <ul class="sz-list" id="szList">${order.map(o => rows[o.i]).join("")}</ul>
                <p class="sz-empty" id="szEmpty" role="status" aria-live="polite"></p>
            </div>`;
        document.body.appendChild(overlay);

        return new Promise(resolve => {
            const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(null); } };
            open = { overlay, resolve, lastFocus: document.activeElement, onKey };
            document.addEventListener("keydown", onKey, true);
            const choose = id => {
                const c = COUNTRIES.find(x => x.id === id);
                if (!c) return;
                storeSet(c.id);
                window.Analytics && Analytics.track("share_zone_picked", { country: c.id, sessionId: s._id || s.id, searched: !!input.value.trim() });
                close({ tz: c.tz, place: nameOf(c) });
            };
            const input = overlay.querySelector("#szSearch");
            const empty = overlay.querySelector("#szEmpty");
            const items = [...overlay.querySelectorAll(".sz-item")];
            const visibleItems = () => items.filter(li => !li.hidden);

            input.addEventListener("input", () => {
                const q = norm(input.value);
                items.forEach(li => { li.hidden = !!q && !matches(li.dataset.search, q); });
                const n = visibleItems().length;
                empty.textContent = n ? "" : tr("szNoMatch", "No country called “{q}”.").replace("{q}", input.value.trim());
                empty.hidden = !!n;
            });
            input.addEventListener("keydown", e => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    const first = visibleItems()[0];
                    if (first) choose(first.querySelector("[data-zone]").dataset.zone);
                } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    visibleItems()[0]?.querySelector("button").focus();
                }
            });
            overlay.querySelector("#szList").addEventListener("keydown", e => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                const btns = visibleItems().map(li => li.querySelector("button"));
                const i = btns.indexOf(document.activeElement);
                if (i === -1) return;
                e.preventDefault();
                if (e.key === "ArrowUp" && i === 0) input.focus();
                else btns[Math.max(0, Math.min(btns.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus();
            });
            empty.hidden = true;

            overlay.addEventListener("click", e => {
                if (e.target === overlay || e.target.closest(".sz-close")) return close(null);
                const btn = e.target.closest("[data-zone]");
                if (btn) choose(btn.dataset.zone);
            });
            // Type straight away with a keyboard; on phones the keyboard waits for a tap
            // on the field, so the whole list stays in view.
            if (window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches) input.focus();
            else overlay.querySelector(".sz-btn")?.focus({ preventScroll: true });
        });
    }

    window.ShareZone = { pick, when, COUNTRIES };
})();

/**
 * invite-share.js: "Share event", the sheet behind every Share event button.
 * A picture and a message for friends, in the language and time zone picked here.
 *
 *   InviteShare.open(s, { hosting, attendees })
 *     s          the session as the event page has it (formatReadingSessionToDisplay)
 *     hosting    true → "I'm hosting…", false → "I'm joining…"
 *     attendees  who's coming as far as the page knows; the sheet asks the API again
 *
 * The picture: js/invite-picture.js. Styles: assets/invite-share.css. What only the
 * picture needs (its fonts, html-to-image) loads when the sheet opens.
 */
(function () {
    const SITE = "https://lingpingclub.com";
    const LANGS = [["en", "English"], ["zh", "中文"], ["th", "ไทย"]];
    const LOCALES = { zh: "zh_CN", th: "th_TH" };

    // en, zh, th: the place on this sheet. zhTime: the city a Chinese message names ("北京时间").
    const ZONES = [
        { id: "bkk", tz: "Asia/Bangkok", flag: "th", en: "Thailand", zh: "泰国", th: "ไทย", zhTime: "曼谷", keys: "bangkok chiang mai phuket 清迈 普吉" },
        { id: "cn", tz: "Asia/Shanghai", flag: "cn", en: "China", zh: "中国", th: "จีน", zhTime: "北京", keys: "beijing shanghai guangzhou shenzhen chengdu chongqing hangzhou 上海 广州 深圳 成都 重庆 杭州" },
        { id: "hk", tz: "Asia/Hong_Kong", flag: "hk", en: "Hong Kong", zh: "香港", th: "ฮ่องกง", zhTime: "香港", keys: "hk" },
        { id: "tw", tz: "Asia/Taipei", flag: "tw", en: "Taiwan", zh: "台湾", th: "ไต้หวัน", zhTime: "台北", keys: "taipei" },
        { id: "sg", tz: "Asia/Singapore", flag: "sg", en: "Singapore", zh: "新加坡", th: "สิงคโปร์", zhTime: "新加坡", keys: "" },
        { id: "my", tz: "Asia/Kuala_Lumpur", flag: "my", en: "Malaysia", zh: "马来西亚", th: "มาเลเซีย", zhTime: "吉隆坡", keys: "kuala lumpur" },
        { id: "jp", tz: "Asia/Tokyo", flag: "jp", en: "Japan", zh: "日本", th: "ญี่ปุ่น", zhTime: "东京", keys: "tokyo osaka 大阪" },
        { id: "kr", tz: "Asia/Seoul", flag: "kr", en: "Korea", zh: "韩国", th: "เกาหลี", zhTime: "首尔", keys: "seoul" },
        { id: "vn", tz: "Asia/Ho_Chi_Minh", flag: "vn", en: "Vietnam", zh: "越南", th: "เวียดนาม", zhTime: "河内", keys: "hanoi ho chi minh 胡志明" },
        { id: "id", tz: "Asia/Jakarta", flag: "id", en: "Indonesia", zh: "印尼", th: "อินโดนีเซีย", zhTime: "雅加达", keys: "jakarta" },
        { id: "in", tz: "Asia/Kolkata", flag: "in", en: "India", zh: "印度", th: "อินเดีย", zhTime: "新德里", keys: "delhi mumbai 孟买" },
        { id: "uk", tz: "Europe/London", flag: "gb", en: "UK", zh: "英国", th: "อังกฤษ", zhTime: "伦敦", keys: "london england britain" },
        { id: "fr", tz: "Europe/Paris", flag: "fr", en: "France", zh: "法国", th: "ฝรั่งเศส", zhTime: "巴黎", keys: "paris" },
        { id: "de", tz: "Europe/Berlin", flag: "de", en: "Germany", zh: "德国", th: "เยอรมนี", zhTime: "柏林", keys: "berlin" },
        { id: "use", tz: "America/New_York", flag: "us", en: "US East", zh: "美国东部", th: "สหรัฐฯ ตะวันออก", zhTime: "纽约", keys: "new york usa america eastern" },
        { id: "usw", tz: "America/Los_Angeles", flag: "us", en: "US West", zh: "美国西部", th: "สหรัฐฯ ตะวันตก", zhTime: "洛杉矶", keys: "los angeles san francisco usa america pacific 旧金山" },
        { id: "au", tz: "Australia/Sydney", flag: "au", en: "Australia", zh: "澳大利亚", th: "ออสเตรเลีย", zhTime: "悉尼", keys: "sydney melbourne 墨尔本" }
    ];
    const zoneById = id => ZONES.find(z => z.id === id);

    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const tx = (key, lang, vars) => InvitePicture.tx(key, lang, vars);
    const siteLang = () => (window.getSiteLanguage ? window.getSiteLanguage() : "en");
    const ui = (key, vars) => tx(key, siteLang(), vars);
    const track = (event, props) => window.Analytics && Analytics.track(event, props);

    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const weChat = /MicroMessenger/i.test(navigator.userAgent);

    /* ---------------- time zones ---------------- */

    // In person, everyone meets there: always the event's local time, with nothing to pick.
    function eventZone(s) {
        const tz = Utils.sessionTimeZone(s) || "Asia/Bangkok";
        const place = tz.split("/").pop().replace(/_/g, " ");
        // English names the city, like the rest of the page: "Bangkok time".
        return { ...(ZONES.find(z => z.tz === tz) || { id: tz, tz, zh: place, th: place, zhTime: place }), en: cityOf(s) || place };
    }

    function defaultZone(s) {
        if (!isOnline(s)) return eventZone(s);
        return ZONES.find(z => z.tz === Utils.getUserTimeZone()) || ZONES.find(z => z.tz === s.timezone) || zoneById("bkk");
    }

    // "GMT−5": the zone's offset on the day of the session, not today's.
    const offset = (zone, date) => Utils.gmtOffset(zone.tz, date).replace("-", "−");
    const shortOffset = (zone, date) => offset(zone, date).replace("GMT", "");

    // Names that start with the text come first, then words that do, then the rest.
    function searchZones(query) {
        const q = query.toLowerCase().trim();
        if (!q) return [];
        const rank = z => {
            const names = [z.en, z.zh, z.th].map(n => n.toLowerCase());
            const text = [...names, z.zhTime, z.keys].join(" ");
            if (names.some(n => n.startsWith(q))) return 0;
            if (text.split(" ").some((w, i, all) => all.slice(i).join(" ").startsWith(q))) return 1;
            return text.includes(q) ? 2 : 3;
        };
        return ZONES.map(z => ({ z, r: rank(z) })).filter(x => x.r < 3).sort((a, b) => a.r - b.r).slice(0, 6).map(x => x.z);
    }

    /* ---------------- the texts ---------------- */

    // Browsers don't agree on the short Thai days ("พฤ." or "พฤหัส").
    const THAI_DAYS = { Sun: "อา.", Mon: "จ.", Tue: "อ.", Wed: "พ.", Thu: "พฤ.", Fri: "ศ.", Sat: "ส." };

    function whenText(s, zone, lang) {
        const start = new Date(s.startTimeISO || s.startTime);
        const end = new Date(start.getTime() + (s.durationMins || 60) * 60000);
        const parts = (locale, options, date) => {
            const found = {};
            new Intl.DateTimeFormat(locale, { timeZone: zone.tz, ...options }).formatToParts(date).forEach(p => { found[p.type] = p.value; });
            return found;
        };
        const gmt = offset(zone, start);
        if (lang === "en") {
            const day = new Intl.DateTimeFormat("en-US", { timeZone: zone.tz, weekday: "short", month: "short", day: "numeric" }).format(start);
            const [a, b] = [start, end].map(d => parts("en-US", { hour: "numeric", minute: "2-digit", hour12: true }, d));
            const time = a.dayPeriod === b.dayPeriod
                ? `${a.hour}:${a.minute}–${b.hour}:${b.minute} ${b.dayPeriod}`
                : `${a.hour}:${a.minute} ${a.dayPeriod}–${b.hour}:${b.minute} ${b.dayPeriod}`;
            return `${day} · ${time} (${zone.en} time, ${gmt})`;
        }
        const clock = d => { const p = parts("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, d); return `${p.hour}:${p.minute}`; };
        const time = `${clock(start)}–${clock(end)}`;
        const date = parts("en-US", { month: "numeric", day: "numeric" }, start);
        if (lang === "zh") return `${date.month}月${date.day}日 ${parts("zh-CN", { weekday: "short" }, start).weekday} · ${time}（${zone.zhTime}时间 ${gmt}）`;
        return `${THAI_DAYS[parts("en-US", { weekday: "short" }, start).weekday]} ${date.day} ${parts("th-TH", { month: "short", day: "numeric" }, start).month} · ${time} น. (เวลา${zone.th} ${gmt})`;
    }

    const isOnline = s => !!s.online || s.type === "online";
    // "Bangkok": the city the site groups the session under.
    const cityOf = s => String(s.city || s.levelName || (typeof s.level === "string" ? s.level : "") || "").trim();

    function whereText(s, translation, lang) {
        if (isOnline(s)) {
            const key = `ishPlatform_${s.online?.platform}`;
            return Object.prototype.hasOwnProperty.call(TRANSLATIONS, key) ? `${tx("ishOnline", lang)} · ${tx(key, lang)}` : tx("ishOnline", lang);
        }
        const clean = v => { const text = String(v || "").trim(); return /^(tba|tbd|to be (announced|decided|confirmed))\.?$/i.test(text) ? "" : text; };
        const place = clean(translation?.location) || clean(s.location);
        if (!place) return tx("ishWhereTba", lang);
        const city = cityOf(s);
        const cityKey = `city${city.replace(/ /g, "")}`;
        const cityText = Object.prototype.hasOwnProperty.call(TRANSLATIONS, cityKey) ? tx(cityKey, lang) : city;
        const named = [city, cityText].some(c => c && place.toLowerCase().includes(c.toLowerCase()));
        return !cityText || named ? place : `${place}${lang === "zh" ? "，" : ", "}${cityText}`;
    }

    // The English title, and the translated one when there is a different one.
    function titles(s, translation, lang) {
        const title = String(s.title || "").trim();
        const other = String(translation?.title || "").trim();
        if (Utils.isPlaceholderTitle(title)) return { title: tx("hsInviteSession", lang), other: "", none: true };
        return { title, other: lang !== "en" && other && other !== title && !Utils.isPlaceholderTitle(other) ? other : "" };
    }

    // "Intermediate", "Beginner to Intermediate", "All levels"; levels with a gap are listed. "" without one.
    function levelText(levels, lang) {
        const known = levels.filter(l => LEVEL_ORDER.includes(l));
        const names = known.map(l => tx(`level_${l}`, lang));
        if (known.length === LEVEL_ORDER.length) return tx("allLevels", lang);
        const first = LEVEL_ORDER.indexOf(known[0]);
        return known.length > 1 && known.every((l, i) => l === LEVEL_ORDER[first + i])
            ? tx("ivLevelsTo", lang, { a: names[0], b: names[names.length - 1] })
            : names.join(lang === "zh" ? "、" : ", ");
    }

    // "🇬🇧 English (Intermediate)", or "🇬🇧 English (Intermediate) · 🇨🇳 Chinese (Beginner)". "" when the session has no language.
    function languageText(s, lang) {
        return groupLanguageLevels(s.languages || []).map(({ code, levels }) => {
            const key = `lang_${code}`;
            const name = Object.prototype.hasOwnProperty.call(TRANSLATIONS, key) ? tx(key, lang) : code;
            const level = levelText(levels, lang);
            const text = !level ? name : lang === "zh" ? `${name}（${level}）` : `${name} (${level})`;
            return LANG_META[code] ? `${LANG_META[code].flag} ${text}` : text;
        }).join(" · ");
    }

    function messageText(s, translation, lang, zone, hosting) {
        const { title, other, none } = titles(s, translation, lang);
        const languages = languageText(s, lang);
        const strip = HostSlots.stripTitleSuffix;
        const both = (a, b) => (!b ? a : lang === "zh" ? `${a}（${b}）` : `${a} (${b})`);
        return [
            tx(hosting ? "ishHelloHost" : "ishHelloGuest", lang, { title: both(strip(title), strip(other)) }),
            "",
            ...(none ? [] : [`💬 ${lang === "zh" ? both(title, other) : title}`]),
            ...(languages ? [languages] : []),
            `🗓 ${whenText(s, zone, lang)}`,
            `📍 ${whereText(s, translation, lang)}`,
            "",
            tx("ishRsvp", lang, { link: `${SITE}/event-detail.html?sessionId=${encodeURIComponent(s.id)}&utm_source=host_invite&utm_content=${lang}` })
        ].join("\n");
    }

    /* ---------------- the session's data ---------------- */

    // A name that's fine to send to friends: some are an email or a phone number.
    function personOf(p) {
        const name = [p?.profile?.displayName, p?.displayName, p?.name]
            .map(n => String(n || "").replace(/\s+/g, " ").trim())
            .find(n => n && n !== "Unknown" && !n.includes("@") && !/^[+\d][\d\s().-]{5,}$/.test(n)) || "";
        return { name, pic: p?.profile?.profilePic || p?.profilePic || "" };
    }

    async function api(path) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const res = await fetch(`${BASE_URL}/reading-sessions/${path}`, { headers: { "X-API-KEY": API_KEY } });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${path}: ${res.status}`);
        return (await res.json()).data;
    }

    // The Chinese and Thai texts, and who's coming now. A part that fails is left out.
    async function loadMore(s, known) {
        const id = encodeURIComponent(s.id);
        const quiet = (request, fallback) => request.catch(e => { console.warn("Share event:", e); return fallback; });
        const [zh, th, rows] = await Promise.all([
            quiet(api(`${id}?locale=${LOCALES.zh}`), null),
            quiet(api(`${id}?locale=${LOCALES.th}`), null),
            quiet(api(`${id}/attendees`).then(list => list || []), known?.length ? known : null)
        ]);
        const hostIds = new Set((s.hosts || []).map(h => String(h?._id || h?.id || h)));
        const seats = [zh?.numberOfSeatsLeft, th?.numberOfSeatsLeft, s.seatsLeft].find(n => typeof n === "number");
        return {
            translations: { zh, th },
            going: rows && rows.filter(r => !hostIds.has(String(r.userId))).map(personOf),
            seatsLeft: seats ?? null
        };
    }

    const loaded = new Map();
    function load(tag, url) {
        if (!loaded.has(url)) {
            loaded.set(url, new Promise((resolve, reject) => {
                const el = document.createElement(tag);
                if (tag === "link") { el.rel = "stylesheet"; el.href = url; } else el.src = url;
                el.onload = resolve;
                el.onerror = () => { loaded.delete(url); el.remove(); reject(new Error(`Couldn't load ${url}`)); };
                document.head.appendChild(el);
            }));
        }
        return loaded.get(url);
    }
    const loadPictureTools = () => Promise.all([
        load("link", "assets/wrapped-fonts.css?v=202612380"),
        load("script", "js/vendor/html-to-image.js?v=11113")
    ]);

    /* ---------------- sharing ---------------- */

    async function copy(text) {
        try {
            await navigator.clipboard.writeText(text);
        } catch (e) { // no permission, or an older browser
            const box = document.createElement("textarea");
            box.value = text;
            box.setAttribute("readonly", "");
            box.style.cssText = "position:fixed;top:0;opacity:0";
            (current?.sheet || document.body).appendChild(box); // inside the sheet, which keeps the focus
            box.select();
            document.execCommand("copy");
            box.remove();
        }
    }

    function toFile(png, name) {
        const bytes = Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0));
        return new File([bytes], name, { type: "image/png" });
    }

    function fileName(s, lang) {
        const slug = String(s.title || "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
        return `lingping-invite-${slug || s.id}-${lang}.png`;
    }

    function download(file) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }

    const canCopyPicture = () => !weChat && !!window.ClipboardItem && !!navigator.clipboard?.write;

    // The big picture over the sheet, to look at, copy, or press and hold.
    function showBig(png, alt, tip, onCopy) {
        const box = document.createElement("div");
        box.className = "ish-hold";
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", alt);
        box.innerHTML = `
            ${tip ? `<p>${esc(tip)}</p>` : ""}
            <img src="${png}" alt="${esc(alt)}">
            <div class="ish-pair">
                ${onCopy ? `<button type="button" class="ish-btn" data-big="copy">${esc(ui("ishCopyPicture"))}</button>` : ""}
                <button type="button" class="ish-btn" data-big="close">${esc(ui("close"))}</button>
            </div>`;
        // Safari doesn't focus a button that's clicked, so go back to the small picture then.
        const back = document.activeElement.closest("button");
        box.querySelector("[data-big=close]").addEventListener("click", () => {
            box.remove();
            (back?.isConnected ? back : current?.sheet.querySelector(".ish-enlarge"))?.focus({ preventScroll: true });
        });
        box.querySelector("[data-big=copy]")?.addEventListener("click", onCopy);
        current.sheet.appendChild(box);
        box.querySelector("button").focus({ preventScroll: true });
    }

    // iPhone: the picture in its own tab to press and hold. Where tabs can't be
    // opened (WeChat, blocked pop-ups), over the sheet.
    function openToHold(png, alt) {
        const tab = weChat ? null : window.open("", "_blank");
        if (!tab) return showBig(png, alt, ui("ishHold"));
        const doc = tab.document;
        const tip = doc.createElement("p"), img = doc.createElement("img");
        tip.textContent = ui("ishHold");
        img.src = png;
        img.alt = alt;
        doc.title = ui("shareEvent");
        doc.head.insertAdjacentHTML("beforeend", '<meta name="viewport" content="width=device-width, initial-scale=1">');
        doc.body.style.cssText = "margin:0;background:#FBF1E2;color:#3A2A1E;font:700 17px/1.4 -apple-system,sans-serif;text-align:center";
        tip.style.cssText = "margin:0;padding:14px 16px";
        img.style.cssText = "display:block;width:100%;max-width:1080px;margin:0 auto;height:auto";
        doc.body.append(tip, img);
    }

    /* ---------------- the sheet ---------------- */

    const svg = (size, shapes) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${shapes}</svg>`;
    const ICONS = {
        close: svg(20, '<path d="M6 6l12 12M18 6L6 18"/>'),
        image: svg(20, '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-4 3 2 4-4 5 4.5"/>'),
        bubble: svg(20, '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
        search: svg(18, '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>'),
        share: svg(20, '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/>')
    };
    const flagImg = zone => `<img class="ish-flag" src="assets/flags/${zone.flag}.svg" alt="" width="24" height="16">`;

    let current = null; // the open sheet

    function sheetHtml(pickZone) {
        return `
<div class="ish-sheet" role="dialog" aria-modal="true" aria-labelledby="ishTitle" tabindex="-1">
    <div class="ish-grab">
        <div class="ish-handle" aria-hidden="true"></div>
        <div class="ish-head"><h2 class="ish-title" id="ishTitle">${esc(ui("shareEvent"))}</h2><button type="button" class="ish-close" aria-label="${esc(ui("close"))}">${ICONS.close}</button></div>
    </div>
    <div class="ish-body">
        <p class="ish-intro">${esc(ui("ishIntro"))}</p>
        <div class="ish-share">
            <div class="ish-preview" aria-live="polite"></div>
            <div class="ish-what">
                <div class="ish-what-label">${esc(ui("ishYoullShare"))}</div>
                <div class="ish-what-row">${ICONS.image}<span>${esc(ui("ishThisPicture"))}</span></div>
                <div class="ish-what-row">${ICONS.bubble}<span>${esc(ui("ishTheMessage"))}</span></div>
                <p class="ish-help">${esc(ui(pickZone ? "ishBothUpdate" : "ishBothUpdateLang"))}</p>
            </div>
        </div>
        <div class="ish-label" id="ishLangLabel">${esc(ui("ishLanguage"))}</div>
        <div class="ish-tabs" role="group" aria-labelledby="ishLangLabel">
            ${LANGS.map(([code, name]) => `<button type="button" class="ish-tab" data-lang="${code}" lang="${code}">${name}</button>`).join("")}
        </div>
        <div class="ish-zone"${pickZone ? "" : " hidden"}>
        <label class="ish-label" for="ishZone">${esc(ui("ishZone"))}</label>
        <label class="ish-search"><span class="ish-search-icon">${ICONS.search}</span><input type="text" id="ishZone" inputmode="search" enterkeyhint="done" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="40"></label>
        <div class="ish-chips" role="group" aria-label="${esc(ui("ishZone"))}" hidden></div>
        <p class="ish-none" role="status"></p>
        </div>
        <div class="ish-msg-head"><label class="ish-label" for="ishMessage">${esc(ui("ishMessage"))}</label><span class="ish-help" id="ishTap">${esc(ui("ishTapToEdit"))}</span></div>
        <textarea class="ish-message" id="ishMessage" aria-describedby="ishTap" spellcheck="false"></textarea>
    </div>
    <div class="ish-foot">
        <button type="button" class="ish-btn ish-btn--main" data-act="share">${ICONS.share}<span>${esc(ui("ishShareBoth"))}</span></button>
        <div class="ish-pair">
            <button type="button" class="ish-btn" data-act="copy">${esc(ui("ishCopyMessage"))}</button>
            <button type="button" class="ish-btn" data-act="save">${esc(ui("ishSavePicture"))}</button>
        </div>
    </div>
    <div class="ish-toast" role="status" hidden></div>
</div>`;
    }

    function open(s, { hosting = false, attendees = [] } = {}) {
        if (current) return;
        const overlay = document.createElement("div");
        overlay.className = "ish-overlay";
        overlay.innerHTML = sheetHtml(isOnline(s));
        document.body.appendChild(overlay);
        const $ = sel => overlay.querySelector(sel);
        const sheet = $(".ish-sheet"), preview = $(".ish-preview"), input = $("#ishZone"), box = $("#ishMessage"), toastBox = $(".ish-toast");
        const start = new Date(s.startTimeISO || s.startTime);
        const lastFocus = document.activeElement, scroll = document.documentElement.style.overflow;
        document.documentElement.style.overflow = "hidden";

        const state = { lang: "en", zone: defaultZone(s), firstZone: null, picked: !isOnline(s), more: null, written: "", png: null };
        const pictures = new Map(); // "en Asia/Bangkok" → PNG
        const props = () => ({ sessionId: s.id, lang: state.lang, tz: state.zone.tz });
        const isOpen = () => current?.sheet === sheet;

        /* closing */

        function close() {
            if (!isOpen()) return;
            current = null;
            document.removeEventListener("keydown", onKey, true);
            clearTimeout(timer);
            overlay.remove();
            document.documentElement.style.overflow = scroll;
            if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
        }

        function onKey(e) {
            const hold = $(".ish-hold");
            if (e.key === "Escape") {
                if (e.isComposing) return; // closes a Chinese keyboard's word list
                e.stopPropagation();
                if (hold) hold.querySelector("[data-big=close]").click(); else close();
            } else if (e.key === "Tab") {
                const all = [...(hold || sheet).querySelectorAll("button, input, textarea")].filter(x => !x.disabled && x.offsetParent);
                const first = all[0], last = all[all.length - 1], at = document.activeElement;
                if (e.shiftKey ? at === first || !all.includes(at) : at === last) {
                    e.preventDefault();
                    (e.shiftKey ? last : first).focus();
                }
            }
        }

        let toastTimer;
        function toast(text) {
            toastBox.textContent = text;
            toastBox.hidden = false;
            clearTimeout(toastTimer);
            toastTimer = setTimeout(hideToast, 5000);
        }
        const hideToast = () => { toastBox.hidden = true; };

        /* message */

        const translation = () => state.more?.translations[state.lang];
        const edited = () => box.value !== state.written;
        function writeMessage() {
            box.value = messageText(s, translation(), state.lang, state.zone, hosting);
            state.written = box.value; // read back: a textarea can change line breaks
            box.lang = state.lang;
            box.scrollTop = 0;
        }

        /* picture */

        let timer, job = 0;
        function setPicture(png) {
            state.png = png;
            $("[data-act=share]").disabled = $("[data-act=save]").disabled = !png;
            preview.classList.toggle("ish-preview--busy", !png);
            preview.innerHTML = png ? `<button type="button" class="ish-enlarge" data-act="enlarge" aria-label="${esc(ui("ishEnlarge"))}"><img src="${png}" alt=""></button>` : "";
        }

        async function draw() {
            const mine = ++job, { lang, zone } = state, key = `${lang} ${zone.tz}`;
            try {
                const [more] = await Promise.all([ready, loadPictureTools()]);
                if (mine !== job || !isOpen()) return;
                const { title, other, none } = titles(s, more.translations[lang], lang);
                const strip = HostSlots.stripTitleSuffix;
                const png = await InvitePicture.toPng({
                    lang, title: none ? tx("ishNoTitle", lang) : strip(title), subtitle: strip(other),
                    when: whenText(s, zone, lang), where: whereText(s, more.translations[lang], lang), online: isOnline(s), city: cityOf(s),
                    photoUrl: s.photoUrl, categories: s.categories, languages: s.languages,
                    hosts: (s.hosts || []).map(personOf), going: more.going, seatsLeft: more.seatsLeft
                });
                pictures.set(key, png);
                if (mine === job && isOpen()) setPicture(png);
            } catch (e) {
                console.error(e);
                if (mine !== job || !isOpen()) return;
                // The message can still go out on its own.
                preview.classList.remove("ish-preview--busy");
                preview.innerHTML = `<button type="button" class="ish-retry">${esc(ui("ishPictureFailed"))}</button>`;
                $("[data-act=share]").disabled = false;
            }
        }

        function updatePicture(wait = 200) {
            clearTimeout(timer);
            job++;
            const done = pictures.get(`${state.lang} ${state.zone.tz}`);
            setPicture(done || null);
            if (!done) timer = setTimeout(draw, wait);
        }

        /* language and time zone */

        function showChoices() {
            overlay.querySelectorAll(".ish-tab").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === state.lang)));
            const query = input.value.trim(), found = searchZones(query);
            const chips = $(".ish-chips");
            chips.hidden = !found.length;
            chips.innerHTML = found.map(z => `<button type="button" class="ish-chip" data-zone="${z.id}">${flagImg(z)}<span>${esc(z[siteLang()] || z.en)} ${shortOffset(z, start)}</span></button>`).join("");
            $(".ish-none").textContent = query && !found.length ? ui("ishNoMatch") : "";
            $(".ish-search-icon").innerHTML = query ? ICONS.search : ICONS.search + flagImg(state.zone);
            input.classList.toggle("ish-input--flag", !query);
            input.placeholder = ui("ishZoneHint", { zone: `${state.zone[siteLang()] || state.zone.en} ${shortOffset(state.zone, start)}` });
        }

        // Changing either one writes the message again, so ask before losing edits.
        function change(next) {
            if (next.lang === state.lang && next.zone === state.zone) return true;
            if (edited() && !window.confirm(ui("ishReplaceEdits"))) return false;
            Object.assign(state, next);
            writeMessage();
            updatePicture();
            return true;
        }

        function pickLang(lang) {
            let zone = state.zone;
            // Chinese → China's time, and back again, until the member picks a zone.
            if (!state.picked) zone = lang === "zh" && state.firstZone.id === "bkk" ? zoneById("cn") : state.firstZone;
            change({ lang, zone });
            showChoices();
        }

        function pickZone(id) {
            if (!change({ lang: state.lang, zone: zoneById(id) })) return;
            state.picked = true;
            input.value = "";
            showChoices();
            input.focus({ preventScroll: true });
        }

        /* buttons */

        const actions = {
            async share() {
                const text = box.value, png = state.png, sent = props();
                const file = png && toFile(png, fileName(s, state.lang));
                // Not waiting long: phones only allow sharing right after the tap.
                await Promise.race([copy(text), new Promise(done => setTimeout(done, 400))]);
                const can = d => { try { return !!navigator.share && !!navigator.canShare && navigator.canShare(d); } catch (e) { return false; } };
                const data = file ? { files: [file], text } : { text };
                if (file ? can({ files: [file] }) : navigator.share) {
                    toast(ui(file ? "ishPasteAfter" : "ishCopied")); // now, so it's read before the app opens
                    try {
                        await navigator.share(data);
                        track("invite_shared", { ...sent, method: file ? "share" : "share_text" });
                        return;
                    } catch (e) {
                        hideToast();
                        if (e?.name === "AbortError") return; // closed the phone's share sheet
                    }
                }
                if (!file) return toast(ui("ishCopied"));
                track("invite_shared", { ...sent, method: "download" });
                if (weChat || iOS) return openToHold(png, ui("ishPictureAlt"));
                download(file);
                toast(ui("ishSavedAndCopied"));
            },
            async copy() {
                await copy(box.value);
                track("invite_copied", props());
                toast(ui("ishCopied"));
            },
            enlarge() {
                const png = state.png;
                const touch = matchMedia("(pointer: coarse)").matches;
                showBig(png, ui("ishPictureAlt"), touch ? ui("ishHoldToCopy") : "", canCopyPicture() ? async () => {
                    try {
                        await navigator.clipboard.write([new ClipboardItem({ "image/png": toFile(png, fileName(s, state.lang)) })]);
                        track("invite_copied", { ...props(), what: "picture" });
                        toast(ui("ishCopied"));
                    } catch (e) {
                        console.warn("Share event:", e);
                        toast(ui("ishHoldToCopy"));
                    }
                } : null);
            },
            save() {
                track("invite_shared", { ...props(), method: "save" });
                if (weChat || iOS) return openToHold(state.png, ui("ishPictureAlt"));
                download(toFile(state.png, fileName(s, state.lang)));
            }
        };

        overlay.addEventListener("click", e => {
            if (e.target === overlay || e.target.closest(".ish-close")) return close();
            const b = e.target.closest("button");
            if (!b) return;
            if (b.dataset.lang) pickLang(b.dataset.lang);
            else if (b.dataset.zone) pickZone(b.dataset.zone);
            else if (b.dataset.act) actions[b.dataset.act]();
            else if (b.classList.contains("ish-retry")) updatePicture(0);
        });
        input.addEventListener("input", showChoices);
        input.addEventListener("keydown", e => {
            if (e.key !== "Enter" || e.isComposing) return;
            e.preventDefault();
            const first = $(".ish-chip");
            if (first) pickZone(first.dataset.zone);
        });

        // Swipe down on the top of the sheet to close it (phones).
        const grab = $(".ish-grab");
        let from = null;
        grab.addEventListener("pointerdown", e => {
            if (e.target.closest("button") || !matchMedia("(max-width: 599px)").matches) return;
            from = e.clientY;
            grab.setPointerCapture(e.pointerId);
            sheet.style.transition = "none";
        });
        grab.addEventListener("pointermove", e => { if (from !== null) sheet.style.transform = `translateY(${Math.max(0, e.clientY - from)}px)`; });
        const drop = e => {
            if (from === null) return;
            const far = e.clientY - from;
            from = null;
            if (e.type === "pointerup" && far > 90) return close();
            sheet.style.transition = sheet.style.transform = "";
        };
        grab.addEventListener("pointerup", drop);
        grab.addEventListener("pointercancel", drop);

        /* start */

        current = { sheet };
        state.firstZone = state.zone;
        document.addEventListener("keydown", onKey, true);
        writeMessage();
        showChoices();
        const ready = loadMore(s, attendees).then(more => {
            state.more = more;
            if (isOpen() && !edited()) writeMessage(); // the translated title is here now
            return more;
        });
        updatePicture(0);
        sheet.focus({ preventScroll: true });
        track("invite_share_opened", { sessionId: s.id, hosting });
    }

    window.InviteShare = { open };
})();

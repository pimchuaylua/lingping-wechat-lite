/**
 * wrapped.js: "Lingping 2026 Wrapped", the parts shared by the home banner
 * (js/wrapped-banner.js), the card (js/wrapped-card.js) and the /wrapped page.
 *
 *   Wrapped.load()            GET /wrapped/2026/me → { doc } | { none: true } | { error: true }
 *   Wrapped.strings(locale)   every text, "zh-CN" or English
 *
 * The answer is kept for this visit, so the banner and the card share one request.
 */
(function () {
    const YEAR = 2026;
    const CACHE_MS = 60 * 60 * 1000;
    const CACHE_NONE_MS = 10 * 60 * 1000;

    const plural = (n, one, many) => (n === 1 ? one : many);
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const yearMonth = iso => String(iso || "").split("-").map(Number);
    // "1 year 5 mo" / "11 months" → { years, months }
    const parseDuration = label => ({
        years: Number((/(\d+) year/.exec(label) || [])[1] || 0),
        months: Number((/(\d+) mo/.exec(label) || [])[1] || 0)
    });

    const STRINGS = {
        en: {
            // Card. {name} is put in by the card, which shortens long names.
            title: ["My ", " Wrapped"],
            yearOf: ["", "'s year in conversations"],
            yearOfNoName: "My year in conversations",
            joined: n => plural(n, "conversation joined", "conversations joined"),
            hosted: n => plural(n, "discussion hosted", "discussions hosted"),
            friends: n => plural(n, "new friend met", "new friends met"),
            duration: label => label,
            since: iso => { const [y, m] = yearMonth(iso); return `with Lingping, since ${MONTHS[m - 1]} ${y}`; },
            citiesTitle: "Joined Lingping in…",
            city: name => name,
            languagesTitle: "Hours of conversation in…",
            hoursIn: (n, lang) => `${plural(n, "hour", "hours")} in ${lang.name}`,
            topTitle: "You've shared many good conversations with…",
            times: n => plural(n, "conversation", "conversations"),
            thanks: "Thank you for every conversation 🧡",
            seeYou: "See you in 2027 · lingpingclub.com",
            // Banner
            label: "LINGPING 2026 WRAPPED",
            headline: name => (name ? `${name}, your year in conversations is ready` : "Your year in conversations is ready"),
            headlineShort: "Your year in conversations is ready",
            teaser: (talks, friends, cities) => [
                `${talks} ${plural(talks, "conversation", "conversations")}`,
                `${friends} new ${plural(friends, "friend", "friends")}`,
                cities && `${cities} ${plural(cities, "city", "cities")}`
            ].filter(Boolean).join(" · "),
            teaserShort: (talks, friends) => `${talks} ${plural(talks, "conversation", "conversations")} · ${friends} ${plural(friends, "friend", "friends")}`,
            see: "See my Wrapped",
            dismiss: "Dismiss",
            // Page
            pageTitle: "My 2026 Wrapped ✨",
            back: "Back",
            loading: "Wrapping up your year… ✨",
            none: "No conversations yet in 2026 — join one and we'll see you in your 2027 Wrapped! 🧡",
            browse: "Browse sessions",
            error: "We couldn't make your Wrapped just now.",
            retry: "Try again",
            imageAlt: "Your Lingping 2026 Wrapped",
            instagram: "Instagram",
            otherApps: "Other apps",
            save: "Save image",
            tipInstagram: "Choose Instagram → Story",
            tipInstagramSaved: "Saved! Open Instagram on your phone and add it to your Story",
            tipHold: "Press and hold the picture → Save to Photos",
            tipSaved: "Saved!",
            linkCopied: "Link copied",
            shareTitle: "My 2026 Lingping Wrapped",
            shareText: "My year in conversations at Lingping Club 🧡 lingpingclub.com"
        },
        "zh-CN": {
            title: ["我的 ", " 年度回顾"],
            yearOf: ["", " 的对话之年"],
            yearOfNoName: "我的对话之年",
            joined: () => "参加的对话",
            hosted: () => "主持的讨论",
            friends: () => "认识的新朋友",
            duration: label => {
                const { years, months } = parseDuration(label);
                if (!years) return `${months} 个月`;
                return `${years} 年${months ? ` ${months} 个月` : ""}`;
            },
            since: iso => { const [y, m] = yearMonth(iso); return `加入 Lingping，始于 ${y} 年 ${m} 月`; },
            citiesTitle: "在这些地方参加过 Lingping",
            city: name => ({ Bangkok: "曼谷", Online: "线上", "Chiang Mai": "清迈", Phuket: "普吉", "Hong Kong": "香港", Guangzhou: "广州", Chengdu: "成都" }[name] || name),
            languagesTitle: "各语言的对话时长",
            hoursIn: (n, lang) => `小时 · ${{ en: "英语", th: "泰语", zh: "中文", yue: "粤语", es: "西班牙语", ja: "日语", fr: "法语", ru: "俄语", it: "意大利语", de: "德语", ko: "韩语" }[lang.code] || lang.name}`,
            topTitle: "与你共度许多愉快对话时光的朋友们",
            times: () => "次对话",
            thanks: "感谢每一次对话 🧡",
            seeYou: "2027 年见 · lingpingclub.com",
            label: "LINGPING 2026 年度回顾",
            headline: name => (name ? `${name}，你的对话之年已生成` : "你的对话之年已生成"),
            headlineShort: "你的对话之年已生成",
            teaser: (talks, friends, cities) => [`${talks} 次对话`, `${friends} 位新朋友`, cities && `${cities} 座城市`].filter(Boolean).join(" · "),
            teaserShort: (talks, friends) => `${talks} 次对话 · ${friends} 位新朋友`,
            see: "查看我的年度回顾",
            dismiss: "关闭",
            pageTitle: "我的 2026 年度回顾 ✨",
            back: "返回",
            loading: "正在生成你的年度回顾… ✨",
            none: "你在 2026 年还没有参加过对话。来参加一次吧，我们在 2027 年度回顾里见！🧡",
            browse: "看看有哪些活动",
            error: "暂时无法生成你的年度回顾。",
            retry: "重试",
            imageAlt: "你的 Lingping 2026 年度回顾",
            instagram: "Instagram",
            otherApps: "其他应用",
            save: "保存图片",
            tipInstagram: "选择 Instagram → 快拍",
            tipInstagramSaved: "已保存！打开手机上的 Instagram 发到快拍",
            tipHold: "长按图片 → 存储到照片",
            tipSaved: "已保存！",
            linkCopied: "链接已复制",
            shareTitle: "我的 Lingping 2026 年度回顾",
            shareText: "我在 Lingping Club 的 2026 对话之年 🧡 lingpingclub.com"
        }
    };

    const strings = locale => STRINGS[locale] || STRINGS.en;
    // Before the member's card is here, the site's language decides.
    const siteLocale = () => (window.getSiteLanguage && getSiteLanguage() === "zh" ? "zh-CN" : "en");

    const cacheKey = userId => `lp_wrapped${YEAR}:${userId}`;

    function readCache(userId) {
        try {
            const saved = JSON.parse(sessionStorage.getItem(cacheKey(userId)));
            const age = Date.now() - saved.at;
            return age >= 0 && age < (saved.result.none ? CACHE_NONE_MS : CACHE_MS) ? saved.result : null;
        } catch (e) { return null; }
    }

    async function load() {
        const userId = localStorage.getItem("userId");
        if (!userId) return { error: true };
        const saved = readCache(userId);
        if (saved) return saved;

        let result = { error: true };
        try {
            const { BASE_URL, API_KEY } = window.CONFIG;
            const res = await fetch(`${BASE_URL}/wrapped/${YEAR}/me?userId=${encodeURIComponent(userId)}`, { headers: { "X-API-KEY": API_KEY } });
            const body = await res.json();
            if (res.ok && body && body.data) result = { doc: body.data };
            // Any other 404 is a problem, not "no conversations".
            else if (res.status === 404 && body && (body.code || body.error) === "no_wrapped") result = { none: true };
        } catch (e) { /* error */ }

        if (!result.error) {
            try { sessionStorage.setItem(cacheKey(userId), JSON.stringify({ at: Date.now(), result })); } catch (e) { /* private mode */ }
        }
        return result;
    }

    function esc(v) {
        return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function track(event, props) {
        if (window.Analytics && typeof Analytics.track === "function") Analytics.track(event, props);
    }

    window.Wrapped = { load, strings, siteLocale, esc, track };
})();

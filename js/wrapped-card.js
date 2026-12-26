/**
 * wrapped-card.js: the 1080×1920 "2026 Wrapped" picture.
 *
 *   WrappedCard.html(doc)     the card's markup (styles: assets/wrapped-card.css)
 *   WrappedCard.toPng(doc)    draws it off-screen → PNG data URL
 *
 * Needs js/wrapped.js, js/vendor/html-to-image.js and assets/wrapped-fonts.css.
 */
(function () {
    const { esc, strings } = Wrapped;
    const LOGO = "/lingping-logo.png";
    const RED = "#D2453A", GREEN = "#2F8A55", BLUE = "#2C74B3", GOLD = "#C98A12", PURPLE = "#7B5CC4";
    const LANGUAGE_COLORS = [RED, GREEN, BLUE, GOLD];
    const RANK_COLORS = [RED, GREEN, BLUE, GOLD, PURPLE];

    /* ---------------- drawings ---------------- */

    const SPARKLE = "M0,-18 Q2,-2 18,0 Q2,2 0,18 Q-2,2 -18,0 Q-2,-2 0,-18Z";
    const SPARKLES = [
        [90, 120, 1.1, GOLD], [990, 150, 0.9, BLUE], [70, 760, 0.7, RED], [1010, 800, 0.8, GREEN],
        [980, 1250, 0.7, GOLD], [1015, 1050, 0.7, PURPLE], [120, 1830, 0.7, BLUE], [960, 1840, 0.9, RED]
    ].map(([x, y, scale, color]) => `<path transform="translate(${x},${y}) scale(${scale})" d="${SPARKLE}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linejoin="round"/>`).join("");

    const GLOBE = `<svg width="46" height="46" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#2C74B3"/><path d="M9,12 q5,-3 9,1 q2,4 -2,6 q-4,1 -3,5 q1,4 -3,4 q-3,-4 -3,-9 q0,-4 2,-7Z M22,7 q6,0 10,5 q-3,2 -6,0 q-3,-1 -4,-5Z M25,20 q4,-2 7,1 q1,5 -3,9 q-3,2 -4,-2 q1,-3 0,-8Z" fill="#7CC57A"/><circle cx="20" cy="20" r="17" fill="none" stroke="#1B4F80" stroke-width="2"/><ellipse cx="20" cy="20" rx="7.5" ry="17" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/><path d="M3,20 H37 M6,11 H34 M6,29 H34" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/></svg>`;

    const petal = deg => `<ellipse cx="15" cy="7" rx="1.6" ry="3.2" fill="#fff" transform="rotate(${deg} 15 10)"/>`;
    const FLAGS = {
        en: `<rect width="30" height="20" fill="#012169"/><path d="M0,0 L30,20 M30,0 L0,20" stroke="#fff" stroke-width="4"/><path d="M0,0 L30,20 M30,0 L0,20" stroke="#C8102E" stroke-width="1.6"/><path d="M15,0 V20 M0,10 H30" stroke="#fff" stroke-width="6"/><path d="M15,0 V20 M0,10 H30" stroke="#C8102E" stroke-width="3.4"/>`,
        th: `<rect width="30" height="20" fill="#A51931"/><rect y="3.33" width="30" height="13.33" fill="#F4F5F8"/><rect y="6.67" width="30" height="6.67" fill="#2D2A4A"/>`,
        zh: `<rect width="30" height="20" fill="#DE2910"/><path d="M5,2.5 L5.9,5.2 L8.8,5.2 L6.5,6.9 L7.4,9.6 L5,8 L2.6,9.6 L3.5,6.9 L1.2,5.2 L4.1,5.2Z" fill="#FFDE00"/><circle cx="10" cy="2" r="0.9" fill="#FFDE00"/><circle cx="12" cy="4" r="0.9" fill="#FFDE00"/><circle cx="12" cy="7" r="0.9" fill="#FFDE00"/><circle cx="10" cy="9" r="0.9" fill="#FFDE00"/>`,
        yue: `<rect width="30" height="20" fill="#DE2910"/>${[0, 72, 144, 216, 288].map(petal).join("")}`,
        ja: `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#BC002D"/>`,
        es: `<rect width="30" height="20" fill="#AA151B"/><rect y="5" width="30" height="10" fill="#F1BF00"/>`,
        unknown: `<rect width="30" height="20" fill="#C9C2BA"/>`
    };
    FLAGS.cn = FLAGS.zh;
    FLAGS.hk = FLAGS.yue;
    const ONLINE = `<svg width="45" height="30" viewBox="0 0 30 20"><rect width="30" height="20" rx="5" fill="#E8F1FA"/><circle cx="15" cy="10" r="7" fill="none" stroke="#2C74B3" stroke-width="1.6"/><ellipse cx="15" cy="10" rx="3" ry="7" fill="none" stroke="#2C74B3" stroke-width="1.3"/><path d="M8,10 H22" stroke="#2C74B3" stroke-width="1.3"/></svg>`;

    // Every flag needs its own clip id: the same id twice breaks in some browsers.
    let flagId = 0;
    function flag(code, width) {
        if (code === "online") return ONLINE;
        const id = `wcFlag${++flagId}`;
        const art = Object.prototype.hasOwnProperty.call(FLAGS, code) ? FLAGS[code] : FLAGS.unknown;
        return `<svg class="wc-flag" width="${width}" height="${width / 1.5}" viewBox="0 0 30 20"><clipPath id="${id}"><rect width="30" height="20" rx="5"/></clipPath><g clip-path="url(#${id})">${art}</g></svg>`;
    }

    /* ---------------- markup ---------------- */

    const THAI = /[\u0E00-\u0E7F]/, CJK = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/;

    function html(doc) {
        const s = strings(doc.locale);
        const zh = doc.locale === "zh-CN";
        const cities = doc.cities || [], languages = (doc.languageHours || []).slice(0, 4), top = (doc.top5 || []).slice(0, 5);

        const thaiName = THAI.test(doc.displayName || "");

        const number = (n, label) => `<div class="wc-card"><div class="wc-big">${esc(n)}</div><div class="wc-lab">${esc(label)}</div></div>`;
        const duration = `<div class="wc-card${doc.hosted ? "" : " wc-wide"}"><div class="wc-mid">${esc(s.duration(doc.durationLabel))}</div><div class="wc-lab">${esc(s.since(doc.since))}</div></div>`;

        const cityCard = cities.length ? `
            <div class="wc-card wc-full">
                <div class="wc-lab2 wc-globe">${GLOBE}<span>${esc(s.citiesTitle)}</span></div>
                <div class="wc-cities">${cities.map(c => `<span class="wc-city">${flag(c.flag, 45)}<span>${esc(s.city(c.name))}</span></span>`).join("")}</div>
            </div>` : "";
        const languageCard = languages.length ? `
            <div class="wc-card wc-full">
                <div class="wc-lab2">${esc(s.languagesTitle)}</div>
                <div class="wc-langs">${languages.map((l, i) => `<div class="wc-lang">${flag(l.code, 60)}<span class="wc-langn" style="color:${LANGUAGE_COLORS[i]}">${esc(l.hours)}</span><span class="wc-langl">${esc(s.hoursIn(l.hours, l))}</span></div>`).join("")}</div>
            </div>` : "";
        const topList = top.length ? `
            <div class="wc-top">
                <div class="wc-h">${esc(s.topTitle)}</div>
                ${top.map((f, i) => `<div class="wc-row"><div class="wc-rank" style="background:${RANK_COLORS[i]}">${i + 1}</div><div class="wc-name${THAI.test(f.name) ? " wc-name--thai" : ""}">${esc(f.name)}</div><div class="wc-count"><b>${esc(f.count)}</b> ${esc(s.times(f.count))}</div></div>`).join("")}
            </div>` : "";
        // Only the name gets "…" when it's too long.
        const yearOf = doc.displayName
            ? `<span class="wc-for-name${CJK.test(doc.displayName) ? " wc-for-name--big" : ""}${thaiName ? " wc-for-name--big wc-for-name--thai" : ""}">${esc(s.yearOf[0] + doc.displayName)}</span><span class="wc-for-rest">${esc(s.yearOf[1])}</span>`
            : `<span class="wc-for-rest">${esc(s.yearOfNoName)}</span>`;
        // The heart has its own font, or a text font could draw it in one colour.
        const thanks = esc(s.thanks).replace("🧡", `<span class="wc-emoji">🧡</span>`);

        return `
<div class="wc${zh ? " wc--zh" : ""}">
    <div class="wc-frame"></div>
    <svg class="wc-sparkles" width="1080" height="1920">${SPARKLES}</svg>
    <div class="wc-in">
        <div class="wc-hd">
            <img class="wc-logo" src="${LOGO}" alt="">
            <div class="wc-club">Lingping Club</div>
            <div class="wc-title">${esc(s.title[0])}<span>2026</span>${esc(s.title[1])}</div>
            <div class="wc-for${thaiName ? " wc-for--thai" : ""}">${yearOf}</div>
        </div>
        <div class="wc-grid">
            ${number(doc.joined, s.joined(doc.joined))}
            ${doc.hosted ? number(doc.hosted, s.hosted(doc.hosted)) : ""}
            ${number(doc.friendsMet, s.friends(doc.friendsMet))}
            ${duration}
            ${cityCard}
            ${languageCard}
        </div>
        ${topList}
        <div class="wc-ft"><div class="wc-thanks">${thanks}</div><div class="wc-see">${esc(s.seeYou)}</div></div>
    </div>
</div>`;
    }

    /* ---------------- fonts ---------------- */

    async function dataUrl(url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        const blob = await res.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    // "U+0-FF, U+131, U+4??" holds one of these characters?
    function rangeHas(range, codes) {
        return range.split(",").some(part => {
            const [from, to] = part.trim().replace(/^U\+/i, "").split("-");
            const low = parseInt(from.replace(/\?/g, "0"), 16);
            const high = parseInt((to || from).replace(/\?/g, "F"), 16);
            return codes.some(c => c >= low && c <= high);
        });
    }

    // The @font-face rules this text needs, with the font files inside. A picture
    // can't load files, and all of them together would be 5 MB.
    async function fontCss(text) {
        const codes = [...new Set(text)].map(c => c.codePointAt(0));
        const sheet = [...document.styleSheets].find(x => (x.href || "").includes("wrapped-fonts.css"));
        const rules = [...sheet.cssRules].filter(r => rangeHas(r.style.getPropertyValue("unicode-range"), codes));
        const css = await Promise.all(rules.map(async r => {
            const file = /url\(["']?([^"')]+)/.exec(r.style.getPropertyValue("src"))[1];
            const font = await dataUrl(new URL(file, sheet.href).href);
            return `@font-face{font-family:${r.style.getPropertyValue("font-family")};font-style:normal;font-weight:${r.style.getPropertyValue("font-weight")};src:url(${font}) format("woff2");unicode-range:${r.style.getPropertyValue("unicode-range")}}`;
        }));
        return css.join("\n");
    }

    // Off-screen text doesn't always start its fonts, so ask for each one.
    async function loadFonts(text) {
        const wanted = [
            ...[600, 700, 800, 900].map(w => `${w} 40px Nunito`),
            "600 40px Mali", '400 40px "Reenie Beanie"',
            ...[500, 700, 900].map(w => `${w} 40px "Noto Sans SC"`)
        ];
        await Promise.all(wanted.map(font => document.fonts.load(font, text)));
        await document.fonts.ready;
    }

    /* ---------------- picture ---------------- */

    async function toPng(doc) {
        const holder = document.createElement("div");
        holder.setAttribute("aria-hidden", "true");
        holder.style.cssText = "position:fixed;left:-10000px;top:0;width:1080px;height:1920px;pointer-events:none";
        holder.innerHTML = html(doc);
        const node = holder.firstElementChild, logo = holder.querySelector(".wc-logo");
        document.body.appendChild(holder);
        try {
            const text = node.textContent;
            const [logoData, fontEmbedCSS] = await Promise.all([dataUrl(LOGO), fontCss(text), loadFonts(text)]);
            logo.src = logoData;
            await logo.decode();
            const options = { width: 1080, height: 1920, pixelRatio: 1, cacheBust: true, fontEmbedCSS };
            // Safari leaves the logo and fonts out of the first pictures it draws.
            const safari = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
            for (let i = 0; i < (safari ? 2 : 0); i++) {
                await htmlToImage.toPng(node, options);
                await new Promise(resolve => setTimeout(resolve, 150));
            }
            return await htmlToImage.toPng(node, options);
        } finally {
            holder.remove();
        }
    }

    window.WrappedCard = { html, toPng };
})();

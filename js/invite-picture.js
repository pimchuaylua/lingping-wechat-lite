/**
 * invite-picture.js: the 1080×1350 picture for inviting friends to a session.
 *
 *   InvitePicture.toPng(view)  → PNG data URL
 *     view = { lang, title, subtitle, when, where, photoUrl, categories, languages,
 *              hosts: [{ name, pic }], going: [{ name, pic }], seatsLeft, city, online }
 *     city: its English name, for the colours; going: null when it couldn't be loaded; seatsLeft: null when unknown.
 *
 * Styles: assets/invite-share.css (.ip…). Needs js/html-picture.js, js/translations.js
 * and js/render-langague-level.js.
 */
(function () {
    const LOGO = "/lingping-logo.png";
    const TAGLINE = "Explore the world, wherever you are"; // English in every language
    const COLORS = ["#D2453A", "#2F8A55", "#2C74B3", "#C98A12", "#7B5CC4", "#ED8542"];
    // Colours per city, the same as the social media posts. Any other city uses bangkok's.
    const CITY_COLORS = {
        "bangkok": { main: "#EE8236", frame: "#F0913F", brand: "#E0732E", light: "#FFE5CF", shadow: "#C2621F", background: "#FDF3E6", handwriting: "#E0732E" },
        "chiang mai": { main: "#2F8A55", frame: "#3FA56A", brand: "#257047", light: "#DDF0E3", shadow: "#1C5534", background: "#F2F7EF", handwriting: "#2F8A55" },
        "hong kong": { main: "#C8382E", frame: "#D2453A", brand: "#A82E25", light: "#FADCD8", shadow: "#82211A", background: "#FBF1EE", handwriting: "#C8382E" },
        "online": { main: "#2C74B3", frame: "#3B87C8", brand: "#245F94", light: "#DCE9F6", shadow: "#1B4A75", background: "#EFF4FA", handwriting: "#2C74B3" }
    };
    const MAX_FACES = 5, MAX_HOSTS = 4;
    const FONTS = [
        ...[600, 700, 800, 900].map(w => `${w} 40px Nunito`),
        '400 40px "Reenie Beanie"',
        ...[700, 800, 900].flatMap(w => [`${w} 40px "Noto Sans SC"`, `${w} 40px "Noto Sans Thai"`])
    ];

    const esc = v => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    // A text from js/translations.js in the picture's language, not the site's.
    const has = key => Object.prototype.hasOwnProperty.call(TRANSLATIONS, key);
    const tx = (key, lang, vars = {}) => (TRANSLATIONS[key][lang] || TRANSLATIONS[key].en).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

    /* ---------------- drawings ---------------- */

    const SPARKLES = [[1010, 120, 1.6, "#C98A12"], [52, 770, 1.3, "#2C74B3"], [1024, 880, 1.2, "#7B5CC4"], [60, 1250, 1.4, "#2F8A55"], [1000, 1290, 1, "#D2453A"]]
        .map(([x, y, scale, color]) => `<path transform="translate(${x} ${y}) scale(${scale})" d="M0 -10 L2.6 -2.6 L10 0 L2.6 2.6 L0 10 L-2.6 2.6 L-10 0 L-2.6 -2.6Z" fill="${color}"/>`).join("");
    const icon = (color, shapes) => `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
    const CALENDAR = icon("var(--ip-brand)", '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>');
    const GLOBE = icon("#2C74B3", '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>');
    const PIN = icon("var(--ip-brand)", '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');

    // Drawn flags, because Windows shows flag emoji as letters.
    const LANGUAGE_FLAGS = { en: "gb", th: "th", zh: "cn", yue: "hk", ja: "jp", fr: "fr", de: "de" };
    const MORE_EMOJI = { tech: "💻", business: "💼" };

    /* ---------------- markup ---------------- */

    function categoryPill(code, lang) {
        const key = has(`ishCat_${code}`) ? `ishCat_${code}` : `cat_${code}`;
        const emoji = CATEGORY_META[code] ? CATEGORY_META[code].label.split(" ")[0] : MORE_EMOJI[code] || "";
        return `<span class="ip-pill">${emoji ? `<span class="ip-emoji">${emoji}</span>` : ""}${esc(has(key) ? tx(key, lang) : code)}</span>`;
    }

    function languagePill({ code, levels }, lang) {
        const level = l => (has(`ishLevel_${l}`) ? tx(`ishLevel_${l}`, lang) : l);
        const range = levels.length > 1 ? `${level(levels[0])}–${level(levels[levels.length - 1])}` : levels.map(level).join("");
        const flag = LANGUAGE_FLAGS[code] ? `<img class="ip-flag" src="/assets/flags/${LANGUAGE_FLAGS[code]}.svg" alt="">`
            : LANG_META[code] ? `<span class="ip-emoji">${LANG_META[code].flag}</span>` : "";
        const name = has(`lang_${code}`) ? tx(`lang_${code}`, lang) : code;
        return `<span class="ip-pill">${flag}${esc(range ? `${name} · ${range}` : name)}</span>`;
    }

    // "Melly, Sorn & Ouou" / "Melly、Sorn、Ouou" / "Melly, Sorn และ Ouou"
    function joinNames(names, lang) {
        if (lang === "zh" || names.length < 2) return names.join("、");
        return `${names.slice(0, -1).join(", ")} ${lang === "th" ? "และ" : "&"} ${names[names.length - 1]}`;
    }

    function face(person, i, cls) {
        if (person.photo) return `<div class="ip-face ${cls}"><img class="ip-face-img" src="${esc(person.photo)}" alt=""></div>`;
        const letter = [...(person.name || "")][0];
        return `<div class="ip-face ${cls}" style="background:${COLORS[i % COLORS.length]}">${letter ? esc(letter.toUpperCase()) : '<span class="ip-emoji">🙂</span>'}</div>`;
    }

    // As CSS variables on the card: --ip-main, --ip-frame… and --ip-soft for the card shadows.
    function cityStyle({ city, online }) {
        const name = String(city || "").toLowerCase().trim();
        const colors = online ? CITY_COLORS.online : (Object.prototype.hasOwnProperty.call(CITY_COLORS, name) && CITY_COLORS[name]) || CITY_COLORS.bangkok;
        const [r, g, b] = [1, 3, 5].map(i => parseInt(colors.main.slice(i, i + 2), 16));
        return [...Object.entries(colors), ["soft", `rgba(${r}, ${g}, ${b}, .17)`]].map(([key, value]) => `--ip-${key}:${value}`).join(";");
    }

    function html(v) {
        const { lang, hosts, going } = v;
        const names = people => people.map(p => p.name).filter(Boolean);
        const pills = [
            ...(v.categories || []).slice(0, 1).map(c => categoryPill(c, lang)),
            ...groupLanguageLevels(v.languages || []).slice(0, 2).map(g => languagePill(g, lang))
        ].join("");

        const hostLabel = `<div class="ip-label">${esc(tx("ishHost", lang))}</div>`;
        const hostNames = esc(joinNames(names(hosts), lang));
        const hostCard = !hosts.length ? "" : hosts.length === 1 ? `
            <div class="ip-card ip-host">
                ${face(hosts[0], 0, "ip-face--host")}
                <div class="ip-host-text">${hostLabel}<div class="ip-host-name" data-fit="22">${hostNames}</div></div>
            </div>` : `
            <div class="ip-card ip-hosts">
                <div class="ip-going-head">${hostLabel}</div>
                <div class="ip-faces">${hosts.map((h, k) => face(h, k, "ip-face--going")).join("")}</div>
                <div class="ip-host-names">${hostNames}</div>
            </div>`;

        const left = v.seatsLeft;
        const spots = left == null ? "" : left <= 0 ? tx("ishFull", lang) : tx(left === 1 ? "ishSpotsOne" : "ishSpots", lang, { n: left });
        const faces = (going || []).slice(0, MAX_FACES), more = (going || []).length - faces.length;
        const people = !going ? "" : !going.length ? `<div class="ip-first">${esc(tx("ishBeFirst", lang))}</div>` : `
            <div class="ip-faces">
                ${faces.map((p, i) => face(p, i + 1, "ip-face--going")).join("")}
                ${more > 0 ? `<div class="ip-face ip-face--going ip-face--more">+${more}</div>` : ""}
            </div>
            <div class="ip-names">${esc(joinNames(names(going), lang))}</div>`;

        return `
<div class="ip ip--${lang}" style="${cityStyle(v)}">
    <div class="ip-frame"></div>
    <svg class="ip-sparkles" width="1080" height="1350">${SPARKLES}</svg>
    <div class="ip-in">
        <div class="ip-head"><img class="ip-logo" src="${LOGO}" alt="">Lingping Club<span class="ip-dot">·</span><span class="ip-tagline">${TAGLINE}</span></div>
        <div class="ip-photo${v.subtitle ? " ip-photo--short" : ""}">
            <div class="ip-photo-in">${v.photo ? `<img class="ip-photo-img" src="${esc(v.photo)}" alt="">` : ""}</div>
            <div class="ip-pills">${pills}</div>
        </div>
        <div class="ip-titles">
            <div class="ip-invited">${esc(tx("ishInvited", lang))}</div>
            <div class="ip-title">${esc(v.title)}</div>
            ${v.subtitle ? `<div class="ip-subtitle">${esc(v.subtitle)}</div>` : ""}
        </div>
        <div class="ip-rows">
            <div class="ip-row"><div class="ip-tile">${CALENDAR}</div><div class="ip-row-text" data-fit="24">${esc(v.when)}</div></div>
            <div class="ip-row"><div class="ip-tile${v.online ? " ip-tile--online" : ""}">${v.online ? GLOBE : PIN}</div><div class="ip-row-text" data-fit="24">${esc(v.where)}</div></div>
        </div>
        <div class="ip-cards${hostCard ? "" : " ip-cards--one"}">
            ${hostCard}
            <div class="ip-card">
                <div class="ip-going-head"><div class="ip-label">${esc(tx("ishGoing", lang))}</div>${spots ? `<div class="ip-spots">${esc(spots)}</div>` : ""}</div>
                ${people}
            </div>
        </div>
        <div class="ip-bar"><div class="ip-bar-in">${esc(tx("ishJoin", lang))} → lingpingclub.com</div></div>
    </div>
</div>`;
    }

    /* ---------------- picture ---------------- */

    // Long texts get smaller first; they're cut with "…" if that isn't enough.
    function fit(node) {
        const shrink = (el, min, tooBig) => {
            let size = parseFloat(getComputedStyle(el).fontSize);
            while (size > min && tooBig(el)) el.style.fontSize = `${size -= 2}px`;
        };
        node.querySelectorAll("[data-fit]").forEach(el => shrink(el, Number(el.dataset.fit), e => e.scrollWidth > e.clientWidth));
        const hosts = node.querySelector(".ip-host-names"); // two lines at most
        if (hosts) shrink(hosts, 16, e => e.scrollWidth > e.clientWidth || e.scrollHeight > 58);
        const title = node.querySelector(".ip-title");
        const overTwoLines = e => e.offsetHeight > parseFloat(getComputedStyle(e).lineHeight) * 2.5;
        shrink(title, 42, overTwoLines);
        if (overTwoLines(title)) {
            const letters = [...title.textContent];
            while (letters.length && overTwoLines(title)) {
                letters.pop();
                title.textContent = `${letters.join("").trimEnd()}…`;
            }
        }
        // Still too tall: the photo gives up the room.
        const box = node.querySelector(".ip-in"), photo = node.querySelector(".ip-photo"), bar = node.querySelector(".ip-bar");
        const extra = bar.offsetTop + bar.offsetHeight - box.clientHeight;
        if (extra > 0) photo.style.height = `${Math.max(220, photo.offsetHeight - extra)}px`;
    }

    // Each photo is downloaded once. null = it couldn't be, and the picture does without.
    const photos = new Map();
    function photo(url, width, height) {
        if (!url) return null;
        const key = `${url} ${width}×${height}`;
        if (!photos.has(key)) photos.set(key, HtmlPicture.cover(url, width, height).catch(e => { console.warn("Invite picture: no photo", e); return null; }));
        return photos.get(key);
    }

    // At most 4 hosts, A to Z.
    function pickHosts(hosts) {
        return [...hosts].sort((a, b) => !a.name - !b.name || a.name.localeCompare(b.name, "en", { sensitivity: "base" })).slice(0, MAX_HOSTS);
    }

    async function toPng(view) {
        const withPhoto = async p => ({ ...p, photo: await photo(p.pic, 96, 96) });
        const [main, hosts, faces] = await Promise.all([
            photo(view.photoUrl, 920, 380),
            Promise.all(pickHosts(view.hosts).map(withPhoto)),
            Promise.all((view.going || []).slice(0, MAX_FACES).map(withPhoto))
        ]);
        const going = view.going && [...faces, ...view.going.slice(MAX_FACES)];
        return HtmlPicture.toPng(html({ ...view, photo: main, hosts, going }), {
            width: 1080, height: 1350, fonts: FONTS, sheets: ["wrapped-fonts.css", "invite-share.css"], layout: fit
        });
    }

    window.InvitePicture = { toPng, tx };
})();

/**
 * reflect-labels.js: Chinese / Thai for the reflect labels.
 *
 * The API sends ratings, feeling tags and kudos as keys + English labels.
 * These look the key up in translations.js (rating_N, rtag_<key>, kudos_<key>)
 * and fall back to the API's English when there's no entry.
 *
 *   ReflectLabels.rating(n, fallback)
 *   ReflectLabels.tag(key, fallback, languages)   languages = English names, e.g. ["Thai"]
 *   ReflectLabels.kudos(key, fallback)
 *   ReflectLabels.fromEnglish(label)              Past Sessions only gets labels, not keys
 */
(function () {
    function dict() { return typeof TRANSLATIONS !== "undefined" ? TRANSLATIONS : {}; }

    function tx(key, fallback) {
        if (!dict()[key] || typeof t !== "function") return fallback;
        const s = t(key);
        return s && s !== key ? s : fallback;
    }

    // "Thai" → 泰语 / ภาษาไทย, via the site's lang_<code> entries.
    function languageName(english) {
        const d = dict();
        const key = Object.keys(d).find(k => k.startsWith("lang_") && d[k]?.en === english);
        return key ? tx(key, english) : english;
    }

    function joinNames(names) {
        if (names.length <= 1) return names[0] || "";
        return `${names.slice(0, -1).join(", ")}${tx("rfAnd", " and ")}${names[names.length - 1]}`;
    }

    function learned(languages, fallback) {
        if (!languages || !languages.length) return fallback;
        const template = tx("rtag_learned_language", "");
        if (!template) return fallback;
        return template.replace("{language}", joinNames(languages.map(languageName)));
    }

    const ReflectLabels = {
        rating: (n, fallback) => tx(`rating_${n}`, fallback),
        tag: (key, fallback, languages) => key === "learned_language" ? learned(languages, fallback) : tx(`rtag_${key}`, fallback),
        kudos: (key, fallback) => tx(`kudos_${key}`, fallback),

        fromEnglish(label) {
            const m = /^Learned (.+)$/.exec(label || "");
            if (m) return learned(m[1].split(/, | and /), label);
            const d = dict();
            const key = Object.keys(d).find(k => (k.startsWith("rtag_") || k.startsWith("kudos_")) && d[k]?.en === label);
            return key ? tx(key, label) : label;
        }
    };

    window.ReflectLabels = ReflectLabels;
})();

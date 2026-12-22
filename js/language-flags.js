/**
 * language-flags.js
 * Round 24px flags for language chips, keyed by language code (GET /reading-sessions/options).
 *
 *   LanguageFlags.html(code)   → <span class="lf"> with an inline SVG (aria-hidden); a language
 *                                 without a flag here gets the globe, same as "Any language"
 *   LanguageFlags.globe()      → the globe ("Any language")
 *   LanguageFlags.has(code)
 *
 * Styles: .lf in assets/language-flags.css. (js/host-slots.js keeps its own small
 * rectangle flags for the weekly slots.)
 */
(function () {
    const GLOBE = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#5A3D66" stroke-width="1.5"><path fill="#EADFF0" stroke="none" d="M0 0h24v24H0z"/><circle cx="12" cy="12" r="6.5"/><ellipse cx="12" cy="12" rx="2.8" ry="6.5"/><path d="M5.5 12h13"/></svg>';
    const svg22 = inner => `<svg width="24" height="24" viewBox="0 0 22 22">${inner}</svg>`;

    const FLAGS = {
        en: svg22('<path fill="#2B4C9B" d="M0 0h22v22H0z"/><path stroke="#FFFFFF" stroke-width="4.2" d="M0 0l22 22M22 0L0 22"/><path stroke="#D8434A" stroke-width="1.5" d="M0 0l22 22M22 0L0 22"/><path stroke="#FFFFFF" stroke-width="6.6" d="M11 0v22M0 11h22"/><path stroke="#D8434A" stroke-width="3.8" d="M11 0v22M0 11h22"/>'),
        th: svg22('<path fill="#D8434A" d="M0 0h22v22H0z"/><path fill="#FFFFFF" d="M0 3.7h22v14.6H0z"/><path fill="#2F3F7F" d="M0 7.3h22v7.4H0z"/>'),
        zh: svg22('<path fill="#DB3A34" d="M0 0h22v22H0z"/><path fill="#FFD54A" d="M7.5 5.7L9.73 12.57L3.89 8.33H11.11L5.27 12.57z"/><g fill="#FFD54A"><circle cx="13" cy="4.8" r=".9"/><circle cx="15.6" cy="7.6" r=".9"/><circle cx="15.6" cy="11.2" r=".9"/><circle cx="13" cy="14" r=".9"/></g>'),
        ja: svg22('<path fill="#FFFFFF" d="M0 0h22v22H0z"/><circle cx="11" cy="11" r="5.2" fill="#D13A45"/>'),
        yue: svg22('<path fill="#DB3A34" d="M0 0h22v22H0z"/><g fill="#FFFFFF"><ellipse cx="11" cy="7.2" rx="1.9" ry="3.3"/><ellipse cx="11" cy="7.2" rx="1.9" ry="3.3" transform="rotate(72 11 11)"/><ellipse cx="11" cy="7.2" rx="1.9" ry="3.3" transform="rotate(144 11 11)"/><ellipse cx="11" cy="7.2" rx="1.9" ry="3.3" transform="rotate(216 11 11)"/><ellipse cx="11" cy="7.2" rx="1.9" ry="3.3" transform="rotate(288 11 11)"/></g>'),
        es: svg22('<path fill="#CF3B3B" d="M0 0h22v22H0z"/><path fill="#FFCB45" d="M0 5.5h22v11H0z"/>'),
        fr: svg22('<path fill="#FFFFFF" d="M0 0h22v22H0z"/><path fill="#2B4C9B" d="M0 0h7.4v22H0z"/><path fill="#D8434A" d="M14.6 0H22v22h-7.4z"/>'),
        ru: svg22('<path fill="#FFFFFF" d="M0 0h22v22H0z"/><path fill="#2F56A8" d="M0 7.3h22v7.4H0z"/><path fill="#D8434A" d="M0 14.7h22V22H0z"/>'),
        it: svg22('<path fill="#FFFFFF" d="M0 0h22v22H0z"/><path fill="#2E8B57" d="M0 0h7.4v22H0z"/><path fill="#D8434A" d="M14.6 0H22v22h-7.4z"/>'),
        de: svg22('<path fill="#2B2B2B" d="M0 0h22v22H0z"/><path fill="#D8434A" d="M0 7.3h22v7.4H0z"/><path fill="#FFCB45" d="M0 14.7h22V22H0z"/>')
    };

    const wrap = inner => `<span class="lf" aria-hidden="true">${inner}</span>`;

    window.LanguageFlags = {
        html: code => wrap(FLAGS[code] || GLOBE),
        globe: () => wrap(GLOBE),
        has: code => !!FLAGS[code]
    };
})();

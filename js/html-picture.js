/**
 * html-picture.js: draws a piece of HTML as a PNG, in the browser.
 *
 *   HtmlPicture.toPng(markup, { width, height, fonts, sheets, layout })  → PNG data URL
 *       fonts   what the text may use, as CSS fonts: ["900 40px Nunito"]
 *       sheets  names of the stylesheets with their @font-face rules: ["wrapped-fonts.css"]
 *       layout  (node) => {}  last changes, once the fonts and images are there
 *   HtmlPicture.cover(url, width, height)  → that photo, cropped to fill the size, as a data URL
 *   HtmlPicture.dataUrl(url)
 *
 * Used by js/wrapped-card.js and js/invite-picture.js. Needs js/vendor/html-to-image.js.
 */
(function () {
    async function dataUrl(url, options) {
        const res = await fetch(url, options);
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        const blob = await res.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    // Photos can be many megabytes, so only the part that shows goes in the picture.
    async function cover(url, width, height) {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 10000);
        try {
            // no-store: the page's own <img> may have cached the photo without its CORS
            // header, and that copy can't be read here.
            const src = await dataUrl(url, { mode: "cors", cache: "no-store", signal: stop.signal });
            const img = new Image();
            img.src = src;
            await img.decode();
            const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
            const w = width / scale, h = height / scale;
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const g = canvas.getContext("2d");
            g.fillStyle = "#fff"; // see-through photos
            g.fillRect(0, 0, width, height);
            g.imageSmoothingQuality = "high";
            g.drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h, 0, 0, width, height);
            return canvas.toDataURL("image/jpeg", 0.92);
        } finally {
            clearTimeout(timer);
        }
    }

    /* ---------------- fonts ---------------- */

    // "U+0-FF, U+131, U+4??" holds one of these characters?
    function rangeHas(range, codes) {
        return range.split(",").some(part => {
            const [from, to] = part.trim().replace(/^U\+/i, "").split("-");
            const low = parseInt(from.replace(/\?/g, "0"), 16);
            const high = parseInt((to || from).replace(/\?/g, "F"), 16);
            return codes.some(c => c >= low && c <= high);
        });
    }

    const plain = family => family.replace(/["']/g, "").trim();

    // The @font-face rules this text needs, with the font files inside. A picture
    // can't load files, and all of them together would be 5 MB.
    async function fontCss(text, fonts, sheets) {
        const codes = [...new Set(text)].map(c => c.codePointAt(0));
        const families = new Set(fonts.map(f => plain(f.replace(/^\S+ \S+ /, ""))));
        const rules = sheets.flatMap(name => {
            const sheet = [...document.styleSheets].find(x => (x.href || "").includes(name));
            return [...sheet.cssRules]
                .filter(r => r instanceof CSSFontFaceRule && families.has(plain(r.style.getPropertyValue("font-family")))
                    && rangeHas(r.style.getPropertyValue("unicode-range"), codes))
                .map(r => ({ r, base: sheet.href }));
        });
        const css = await Promise.all(rules.map(async ({ r, base }) => {
            const file = /url\(["']?([^"')]+)/.exec(r.style.getPropertyValue("src"))[1];
            const font = await dataUrl(new URL(file, base).href);
            return `@font-face{font-family:${r.style.getPropertyValue("font-family")};font-style:normal;font-weight:${r.style.getPropertyValue("font-weight")};src:url(${font}) format("woff2");unicode-range:${r.style.getPropertyValue("unicode-range")}}`;
        }));
        return css.join("\n");
    }

    // Off-screen text doesn't always start its fonts, so ask for each one.
    async function loadFonts(text, fonts) {
        await Promise.all(fonts.map(font => document.fonts.load(font, text)));
        await document.fonts.ready;
    }

    /* ---------------- picture ---------------- */

    async function toPng(markup, { width, height, fonts, sheets, layout }) {
        const holder = document.createElement("div");
        holder.setAttribute("aria-hidden", "true");
        holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
        holder.innerHTML = markup;
        const node = holder.firstElementChild;
        document.body.appendChild(holder);
        try {
            const text = node.textContent;
            const images = [...node.querySelectorAll("img")].map(async img => {
                const src = img.getAttribute("src");
                if (!src.startsWith("data:")) img.src = await dataUrl(src);
                await img.decode();
            });
            const [fontEmbedCSS] = await Promise.all([fontCss(text, fonts, sheets), loadFonts(text, fonts), ...images]);
            if (layout) layout(node);
            const options = { width, height, pixelRatio: 1, cacheBust: true, fontEmbedCSS };
            // Safari leaves images and fonts out of the first pictures it draws.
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

    window.HtmlPicture = { toPng, cover, dataUrl };
})();

/**
 * wrapped-page.js: /wrapped. Loads the member's 2026 Wrapped, makes the picture
 * and shows it with three buttons: Instagram, Other apps, Save image.
 */
(function () {
    if (!localStorage.getItem("userId")) return; // on the way to login

    const { esc, track } = Wrapped;
    const SITE = "https://lingpingclub.com";
    const main = document.getElementById("wpMain"), toastBox = document.getElementById("wpToast");
    let s = Wrapped.strings(Wrapped.siteLocale());

    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const phone = iOS || /Android/i.test(navigator.userAgent);
    // WeChat can't download files; pressing and holding the picture works.
    const weChat = /MicroMessenger/i.test(navigator.userAgent);

    const ICONS = {
        instagram: `<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="wpIg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#FEDA75"/><stop offset=".3" stop-color="#FA7E1E"/><stop offset=".6" stop-color="#D62976"/><stop offset="1" stop-color="#4F5BD5"/></linearGradient></defs><rect x="1" y="1" width="22" height="22" rx="6.5" fill="url(#wpIg)"/><rect x="5" y="5" width="14" height="14" rx="4.2" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16.2" cy="7.8" r="1.1" fill="#fff"/></svg>`,
        otherApps: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5"/><path d="M7 11H5.5A1.5 1.5 0 0 0 4 12.5v7A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H17"/></svg>`,
        save: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 10.5L12 15l4.5-4.5"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/></svg>`
    };

    let toastTimer;
    function toast(text) {
        toastBox.textContent = text;
        toastBox.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toastBox.hidden = true; }, 6000);
    }

    function useLocale(locale) {
        s = Wrapped.strings(locale);
        document.documentElement.lang = locale;
        document.title = `${s.pageTitle} · Lingping Club`;
        document.getElementById("wpTitle").textContent = s.pageTitle;
        document.getElementById("wpBack").setAttribute("aria-label", s.back);
    }

    function message(text, action) {
        main.innerHTML = `<div class="wp-msg"><p>${esc(text)}</p>${action || ""}</div>`;
    }

    /* ---------------- sharing ---------------- */

    function toFile(png, name) {
        const bytes = Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0));
        return new File([bytes], name, { type: "image/png" });
    }

    function fileName(name) {
        const safe = String(name || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim().slice(0, 60);
        return `lingping-2026-wrapped${safe ? `-${safe}` : ""}.png`;
    }

    const canShare = data => { try { return !!navigator.canShare && navigator.canShare(data); } catch (e) { return false; } };

    // Closing the share sheet isn't an error. Anything else → fallback.
    async function share(data, fallback) {
        try { await navigator.share(data); } catch (e) {
            if (e && e.name !== "AbortError") fallback();
        }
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

    // iPhone: the picture in its own tab, with how to save it.
    function openToHold(png) {
        const tab = window.open("", "_blank");
        if (!tab) return toast(s.tipHold); // the picture on this page works too
        const d = tab.document;
        d.title = s.pageTitle;
        d.head.insertAdjacentHTML("beforeend", `<meta name="viewport" content="width=device-width, initial-scale=1">`);
        d.body.style.cssText = "margin:0;background:#FBF1E2;color:#3A2A1E;font:700 17px/1.4 -apple-system,sans-serif;text-align:center";
        const tip = d.createElement("p"), img = d.createElement("img");
        tip.textContent = s.tipHold;
        tip.style.cssText = "margin:0;padding:14px 16px";
        img.src = png;
        img.alt = s.imageAlt;
        img.style.cssText = "display:block;width:100%;height:auto";
        d.body.append(tip, img);
    }

    // true = saved as a file; false = the member has to press and hold.
    function save(png, file) {
        if (weChat) { toast(s.tipHold); return false; }
        if (iOS) { openToHold(png); return false; }
        download(file);
        return true;
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(SITE);
        } catch (e) {
            const box = document.createElement("textarea");
            box.value = SITE;
            box.style.cssText = "position:fixed;opacity:0";
            document.body.appendChild(box);
            box.select();
            document.execCommand("copy");
            box.remove();
        }
        toast(s.linkCopied);
    }

    function show(doc, png) {
        const file = toFile(png, fileName(doc.displayName));
        const button = key => `<button type="button" class="wp-btn" data-share="${key}">${ICONS[key]}<span>${esc(s[key])}</span></button>`;
        main.innerHTML = `
            <img class="wp-img" src="${png}" alt="${esc(s.imageAlt)}" width="1080" height="1920">
            <div class="wp-actions">${button("instagram")}${button("otherApps")}${button("save")}</div>`;

        const actions = {
            instagram() {
                const saveInstead = () => { if (save(png, file)) toast(s.tipInstagramSaved); };
                // A computer's share menu has no Instagram, so there it saves.
                if (!phone || !canShare({ files: [file] })) return saveInstead();
                toast(s.tipInstagram);
                share({ files: [file] }, saveInstead);
            },
            otherApps() {
                if (!phone || !navigator.share) return copyLink();
                const withFile = { files: [file], title: s.shareTitle, text: s.shareText };
                share(canShare(withFile) ? withFile : { text: s.shareText, url: SITE }, copyLink);
            },
            save() {
                if (save(png, file)) toast(s.tipSaved);
            }
        };
        main.querySelectorAll("[data-share]").forEach(b => b.addEventListener("click", () => {
            track("wrapped_share", { button: b.dataset.share });
            actions[b.dataset.share]();
        }));
    }

    /* ---------------- start ---------------- */

    async function start() {
        main.innerHTML = `<div class="wp-loading"><p>${esc(s.loading)}</p></div>`;
        const { doc, none } = await Wrapped.load();
        if (none) {
            track("wrapped_none");
            return message(s.none, `<a class="wp-main-btn" href="/">${esc(s.browse)}</a>`);
        }
        try {
            if (!doc) throw new Error("load failed");
            useLocale(doc.locale);
            const loading = main.querySelector(".wp-loading p");
            if (loading) loading.textContent = s.loading;
            show(doc, await WrappedCard.toPng(doc));
            track("wrapped_shown");
        } catch (e) {
            console.error(e);
            message(s.error, `<button type="button" class="wp-main-btn" id="wpRetry">${esc(s.retry)}</button>`);
            document.getElementById("wpRetry").addEventListener("click", start);
        }
    }

    useLocale(Wrapped.siteLocale());
    start();
})();

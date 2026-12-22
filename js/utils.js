// utils.js?v=20250210
window.Utils = {
    // Locale to format dates/times in — follows the site's EN/中文 toggle
    // (translate.js) where available, English elsewhere.
    _dateLocale() {
        return (typeof window.getSiteLanguage === "function" && window.getSiteLanguage() === "zh") ? "zh-CN" : "en-US";
    },

    /* ---------------- Event time zones ----------------
       Online sessions show the viewer's own (device) time; in-person sessions show
       the time where the event is. Pass sessionTimeZone(session) as `tz` to
       formatDate / formatTime / getTimeZoneName / dateKey; no tz = device time. */

    // In-person city → IANA zone. The city wins over a stored `timezone` because some
    // sessions carry the wrong one (Hong Kong ones are saved as Asia/Shanghai).
    CITY_TIME_ZONES: {
        "bangkok": "Asia/Bangkok", "chiang mai": "Asia/Bangkok", "phuket": "Asia/Bangkok",
        "hong kong": "Asia/Hong_Kong", "chengdu": "Asia/Shanghai", "guangzhou": "Asia/Shanghai"
    },

    // undefined = the device's zone (online, or nothing to go on).
    sessionTimeZone(s) {
        if (!s || s.online || s.type === "online") return undefined;
        const city = String(s.city || s.levelName || (typeof s.level === "string" ? s.level : s.level?.name) || "").toLowerCase().trim();
        const tz = this.CITY_TIME_ZONES[city] || s.timezone || (/online/.test(city) ? undefined : "Asia/Bangkok");
        try {
            if (tz) new Intl.DateTimeFormat("en-US", { timeZone: tz });
            return tz;
        } catch (e) {
            return "Asia/Bangkok"; // unknown zone name
        }
    },

    // "YYYY-MM-DD" of a moment in a zone (for grouping by day).
    dateKey(input, tz) {
        const d = input instanceof Date ? input : new Date(input);
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
        const get = type => parts.find(p => p.type === type)?.value;
        return `${get("year")}-${get("month")}-${get("day")}`;
    },

    _hoursMinutes(d, tz) {
        const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d);
        const get = type => Number(parts.find(p => p.type === type)?.value);
        return { h: get("hour") % 24, m: get("minute") };
    },

    formatDate(input, tz) {
        let d;

        if (input instanceof Date) {
            d = input;
        } else if (typeof input === "string") {
            // Handles both ISO strings and YYYY-MM-DD
            d = new Date(input);
        } else {
            return "—";
        }

        if (isNaN(d)) return "—";

        // A bare "YYYY-MM-DD" is a calendar date: show that date, whatever the zone.
        if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
            const [y, m, day] = input.split("-").map(Number);
            d = new Date(Date.UTC(y, m - 1, day, 12));
            tz = "UTC";
        }

        return d.toLocaleDateString(this._dateLocale(), {
            weekday: "short",
            month: "short",
            day: "numeric",
            timeZone: tz
        });
    }
    , formatLastValidDay(input) {
        let d;

        if (input instanceof Date) {
            d = new Date(input);
        } else if (typeof input === "string") {
            d = new Date(input);
        } else {
            return "—";
        }

        if (isNaN(d.getTime())) return "—";

        // Display the previous day
        d.setDate(d.getDate() - 1);

        return d.toLocaleDateString(this._dateLocale(), {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric"
        });
    }, formatFullDate(input) {
        let d;

        if (input instanceof Date) {
            d = input;
        } else if (typeof input === "string") {
            // Handles both ISO strings and YYYY-MM-DD
            d = new Date(input);
        } else {
            return "—";
        }

        if (isNaN(d.getTime())) return "—";

        return d.toLocaleDateString(this._dateLocale(), {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric"
        });
    },

    // Chinese day-period conventions split evening out from afternoon
    // (6pm+ reads as 晚上, not 下午), which Intl's built-in hour12
    // AM/PM doesn't support — so for zh we build the string by hand.
    formatTime(input, tz) {
        let d;
        if (input instanceof Date) d = input;
        else if (typeof input === "string") d = new Date(input);
        else return "—";

        if (isNaN(d)) return "—";

        if (this._dateLocale() !== "zh-CN") {
            return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone: tz });
        }

        const hm = this._hoursMinutes(d, tz);
        const h = hm.h;
        const m = String(hm.m).padStart(2, "0");
        let period;
        if (h >= 18) period = "晚上";
        else if (h >= 12) period = "下午";
        else if (h >= 6) period = "上午";
        else period = "凌晨";

        let h12 = h % 12;
        if (h12 === 0) h12 = 12;

        return `${period}${String(h12).padStart(2, "0")}:${m}`;
    },

    // getTimeZoneName() {
    //     const d = new Date();
    //     return new Intl.DateTimeFormat("en-US", {
    //         timeZoneName: "short"
    //     }).format(d).split(", ").pop();
    // },

    getUserTimeZone() {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    },

    // Readable zone: "Bangkok time, GMT+7" (zh "曼谷时间，GMT+7", th "เวลากรุงเทพฯ, GMT+7").
    // place: the city to name, when known (an in-person event's city); else from the zone id.
    getTimeZoneName(zone, place) {
        const tz = zone || this.getUserTimeZone() || "UTC";
        const city = place || tz.split("/").pop().replace(/_/g, " ");
        const tpl = this._tr("tzReadable", "{city} time, {offset}");
        return tpl.replace("{city}", this._cityName(city)).replace("{offset}", this.gmtOffset(tz));
    },

    // The zone name for a session: device zone + its city online, the event's city in person.
    sessionZoneName(s) {
        const tz = this.sessionTimeZone(s);
        if (!tz) return this.getTimeZoneName();
        const city = String(s.city || s.levelName || (typeof s.level === "string" ? s.level : s.level?.name) || "").trim();
        return this.getTimeZoneName(tz, this.CITY_TIME_ZONES[city.toLowerCase()] ? city : "");
    },

    // "GMT+7", "GMT+5:30", "GMT-5", "GMT+0" for a zone at a moment (default now).
    gmtOffset(tz, date = new Date()) {
        try {
            const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(date);
            const v = parts.find(p => p.type === "timeZoneName")?.value;
            if (v && /^GMT[+-]/.test(v)) return v;
            if (v === "GMT" || v === "UTC") return "GMT+0";
        } catch (e) { /* older browsers: no shortOffset */ }
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23"
        }).formatToParts(date);
        const get = type => Number(parts.find(p => p.type === type)?.value);
        const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
        const mins = Math.round((local - Math.floor(date.getTime() / 60000) * 60000) / 60000);
        const hh = Math.trunc(Math.abs(mins) / 60), mm = Math.abs(mins) % 60;
        return `GMT${mins < 0 ? "-" : "+"}${hh}${mm ? ":" + String(mm).padStart(2, "0") : ""}`;
    },

    // City names from translations.js (cityBangkok …) in the site language; others as is.
    _cityName(city) {
        const key = "city" + String(city).replace(/(^|\s)(\w)/g, (m, sp, c) => c.toUpperCase()).replace(/\s+/g, "");
        return this._tr(key, city);
    },

    // The description open slots come with ("Details to be announced. Our host will
    // share the topic…", "TBD", "NA", …) or nothing: a host has to write their own.
    isPlaceholderDescription(text) {
        const t = String(text ?? "").trim();
        return !t
            || /^(na|n\/a|tbd|tba)\.?$/i.test(t)
            || /^details\s+(tbd|tba|to be announced)\b/i.test(t)
            || /^to be announced\b/i.test(t);
    },

    // A title the office put on an open slot ("Topic to be announced", "Topic TBD (English…)"), or none.
    isPlaceholderTitle(title) {
        const t = String(title ?? "").trim();
        return !t
            || /^topic\s*[:\-]?\s*(tbd|tba|to be (announced|decided|confirmed))\b/i.test(t)
            || /\bTBD\b/.test(t);
    },

    _tr(key, fallback) {
        if (typeof window.t !== "function") return fallback;
        const v = window.t(key);
        return v && v !== key ? v : fallback;
    },

    // Production rejects uploads over ~1 MB (413, which the browser reports as
    // a CORS error), so resize + re-encode photos as JPEG before uploading.
    // Steps the quality down until the file fits; returns a File.
    async compressImage(file, { maxDim = 1600, maxBytes = 900 * 1024 } = {}) {
        if (!file || !file.type.startsWith("image/") || file.type === "image/gif") return file;
        if (file.size <= maxBytes && file.type === "image/jpeg") return file;

        let bitmap;
        try {
            bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        } catch (err) {
            // e.g. HEIC on browsers that can't decode it — upload the original.
            return file;
        }

        let dim = maxDim;
        for (let attempt = 0; attempt < 6; attempt++) {
            const scale = Math.min(1, dim / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(bitmap.width * scale);
            canvas.height = Math.round(bitmap.height * scale);
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#fff"; // transparent PNG areas would turn black in JPEG
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

            for (const quality of [0.85, 0.75, 0.65]) {
                const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
                if (blob && blob.size <= maxBytes) {
                    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
                    return new File([blob], name, { type: "image/jpeg" });
                }
            }
            dim = Math.round(dim * 0.75);
        }
        return file;
    },

    goBackOrHome(fallbackUrl = "../index.html") {
        if (document.referrer && document.referrer !== "") {
            window.history.back();
        } else {
            window.location.href = fallbackUrl;
        }
    }
};

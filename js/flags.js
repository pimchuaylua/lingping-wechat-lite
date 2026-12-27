/**
 * flags.js
 * Feature flags. Each flag's value, first match wins:
 *   1. localStorage "lp_flag_<name>" = "1" | "0"            (one browser, for testing)
 *      set it with ?flags=invite_mock or ?flags=-invite_friends in the URL
 *   2. window.CONFIG.FEATURES = { invite_friends: false }  (config.js, per environment)
 *   3. DEFAULTS below (anything not listed is off)
 *
 *   Flags.isOn("invite_friends")
 *
 * Flags in use:
 *   invite_friends  "Invite people you like" card on the You're hosting! screen and event-detail (on by default)
 *   invite_mock     answer the invite endpoints with fake data (off)
 */
(function () {
    const DEFAULTS = {
        invite_friends: true
    };

    try {
        const fromUrl = new URLSearchParams(location.search).get("flags");
        if (fromUrl) fromUrl.split(",").map(s => s.trim()).filter(Boolean).forEach(f => {
            const off = f.startsWith("-");
            localStorage.setItem(`lp_flag_${f.replace(/^-/, "")}`, off ? "0" : "1");
        });
    } catch (e) { /* storage blocked */ }

    function isOn(name) {
        try {
            const local = localStorage.getItem(`lp_flag_${name}`);
            if (local === "1") return true;
            if (local === "0") return false;
        } catch (e) { /* storage blocked */ }
        const configured = window.CONFIG?.FEATURES?.[name];
        if (typeof configured === "boolean") return configured;
        return DEFAULTS[name] === true;
    }

    window.Flags = { isOn };
})();

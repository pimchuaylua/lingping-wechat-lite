/**
 * hosting-events.js: saves what members do around hosting (POST /hosting/events)
 * and remembers what led them to it.
 *
 *   HostingEvents.save(event, props)     promise, rejects when it wasn't saved
 *   HostingEvents.track(event, props)    same, but never gets in the way
 *   HostingEvents.setSource(source)      "banner" | "booked_3" | "booked_4" | "coming_up" | "host_button"
 *   HostingEvents.dateBooked(sessionId)  they claimed a slot or created a session
 */
(function () {
    const SOURCE_KEY = "lp_hostingSource";
    const SOURCE_MS = 60 * 60 * 1000; // a tap from over an hour ago isn't why they host

    // Also saved for visitors who aren't logged in, without a member.
    const VISITOR_EVENTS = ["host_banner_clicked", "host_info_opened"];

    async function save(event, props = {}) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        const res = await fetch(`${BASE_URL}/hosting/events`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY },
            body: JSON.stringify({ userId: localStorage.getItem("userId") || undefined, event, ...props }),
            keepalive: true // still sent when the tap also opens another page
        });
        if (!res.ok) throw new Error(`POST /hosting/events ${event} failed: ${res.status}`);
    }

    function track(event, props) {
        if (!localStorage.getItem("userId") && !VISITOR_EVENTS.includes(event)) return;
        save(event, props).catch(err => console.error(err));
    }

    function setSource(source) {
        sessionStorage.setItem(SOURCE_KEY, JSON.stringify({ source, at: Date.now() }));
    }

    function dateBooked(sessionId) {
        const saved = JSON.parse(sessionStorage.getItem(SOURCE_KEY) || "null");
        sessionStorage.removeItem(SOURCE_KEY);
        const source = saved && Date.now() - saved.at < SOURCE_MS ? saved.source : "other";
        track("hosting_date_booked", { source, sessionId });
    }

    window.HostingEvents = { save, track, setSource, dateBooked };
})();

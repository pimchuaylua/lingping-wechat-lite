/**
 * share-to-feed.js
 * Compose screen for a generic (no session) public Feed post.
 * POST /users/{userId}/learnings — sessionId omitted entirely (feed posts
 * aren't tied to a session), wordsLearned sent as [""] since the backend
 * still requires a non-empty array even though the field itself is meant
 * to be optional for this flow (see plan notes — verified via a live test).
 *
 * ?postId=<id> edits one of your own posts instead: prefilled from
 * GET /feed/:id, saved with PATCH /users/{userId}/learnings/{id}.
 */

(function () {
    const { BASE_URL, API_KEY } = window.CONFIG;
    const MAX_PHOTOS = 10;

    const userId = localStorage.getItem("userId");
    if (!userId) {
        localStorage.setItem("redirectAfterLogin", window.location.href);
        window.location.href = "login.html";
        return;
    }

    let pendingPhotos = []; // new: { file, previewUrl }; already on the post being edited: { url, previewUrl }
    let hasUnsavedChanges = false;
    let isSubmitting = false;

    let pastSessions = null; // null = not fetched yet
    let selectedSession = null; // { _id, title, startTime }

    // Opened from a past session (past-session.html / "Write the first post"):
    // pre-attach that session and return there after posting or cancelling.
    const query = new URLSearchParams(window.location.search);
    const editPostId = query.get("postId");
    let editing = null; // the post being edited, once loaded
    const presetSessionId = editPostId ? null : query.get("sessionId");
    const returnUrl = presetSessionId
        ? `past-session.html?sessionId=${encodeURIComponent(presetSessionId)}`
        : "index.html?tab=feed";

    const tr = (key, fallback) => (window.t && t(key) !== key) ? t(key) : fallback;
    const postLabel = () => editPostId ? tr("editPostSave", "Save") : tr("post", "Post");

    // After posting or cancelling. An edit goes back to wherever the pencil was tapped.
    function leave() {
        hasUnsavedChanges = false;
        if (!editPostId) {
            window.location.href = returnUrl;
            return;
        }
        let fromSite = false;
        try {
            const from = new URL(document.referrer);
            fromSite = from.origin === location.origin && !/login\.html$/.test(from.pathname);
        } catch (err) { }
        if (fromSite && history.length > 1) history.back();
        else window.location.replace(`feed-detail.html?postId=${encodeURIComponent(editPostId)}`);
    }

    // "Wuhan, China" — prefilled from GET /geo/city (IP lookup), editable.
    // Sent as `city`; the feed shows it when there's no venue to show.
    let postCity = "";
    let locationTouched = false; // user edited/removed → don't overwrite with detection

    function resizeImage(file, maxDimension = 1600, quality = 0.8) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            const reader = new FileReader();

            reader.onload = (e) => { img.src = e.target.result; };

            img.onload = () => {
                const canvas = document.createElement("canvas");
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > maxDimension) {
                        height = Math.round((height * maxDimension) / width);
                        width = maxDimension;
                    }
                } else {
                    if (height > maxDimension) {
                        width = Math.round((width * maxDimension) / height);
                        height = maxDimension;
                    }
                }

                canvas.width = width;
                canvas.height = height;
                canvas.getContext("2d").drawImage(img, 0, 0, width, height);

                canvas.toBlob(
                    (blob) => blob ? resolve(blob) : reject(new Error("Image compression failed")),
                    "image/jpeg",
                    quality
                );
            };

            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function updatePostButtonState() {
        const text = document.getElementById("thoughtsInput").value.trim();
        const hasPhoto = pendingPhotos.length > 0;
        document.getElementById("postBtn").disabled = !(text || hasPhoto) || (!!editPostId && !editing);
    }

    window.onComposeChange = function () {
        hasUnsavedChanges = true;
        updatePostButtonState();
    };

    function renderPhotoGrid() {
        const grid = document.getElementById("photoGrid");
        const addTile = document.getElementById("photoAddTile");

        grid.querySelectorAll(".share-photo-thumb").forEach(el => el.remove());

        pendingPhotos.forEach((p, i) => {
            const tile = document.createElement("div");
            tile.className = "share-photo-thumb";
            tile.innerHTML = `
                <img src="${escapeHtml(p.previewUrl)}" alt="">
                <button type="button" class="share-photo-remove" aria-label="Remove photo" onclick="removePhoto(${i})">×</button>
            `;
            grid.insertBefore(tile, addTile);
        });

        addTile.style.display = pendingPhotos.length >= MAX_PHOTOS ? "none" : "flex";
        updatePostButtonState();
    }

    window.removePhoto = function (index) {
        if (pendingPhotos[index].file) URL.revokeObjectURL(pendingPhotos[index].previewUrl);
        pendingPhotos.splice(index, 1);
        hasUnsavedChanges = true;
        renderPhotoGrid();
    };

    window.onPhotosSelected = function (event) {
        const files = Array.from(event.target.files || []);
        event.target.value = "";

        const room = MAX_PHOTOS - pendingPhotos.length;
        files.slice(0, room).forEach(file => {
            pendingPhotos.push({ file, previewUrl: URL.createObjectURL(file) });
        });

        hasUnsavedChanges = true;
        renderPhotoGrid();
    };

    function showError(msg) {
        const el = document.getElementById("composeError");
        el.textContent = msg;
        el.hidden = false;
    }

    function clearError() {
        document.getElementById("composeError").hidden = true;
    }

    /* ---------------- Attach a past session (optional) ---------------- */

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function placeFromLevel(level) {
        if (!level) return "";
        const parts = level.split(":");
        return parts.length > 1 ? parts[1].trim() : "";
    }

    function sessionSubtitle(session) {
        const place = placeFromLevel(session.level);
        const date = Utils.formatDate(session.startTime);
        return place ? `${date} · ${place}` : date;
    }

    function renderSessionList(state) {
        const list = document.getElementById("sessionList");

        if (state === "loading") {
            list.innerHTML = `<div class="share-session-status" data-i18n="loadingSessions">Loading your sessions…</div>`;
        } else if (state === "error") {
            list.innerHTML = `<div class="share-session-status" data-i18n="sessionsLoadError">Couldn't load your sessions.</div>`;
        } else if (!pastSessions || !pastSessions.length) {
            list.innerHTML = `<div class="share-session-status" data-i18n="noPastSessions">No past sessions yet</div>`;
        } else {
            list.innerHTML = pastSessions.map(session => `
                <div class="session-row ${selectedSession?._id === session._id ? "session-row--selected" : ""}" data-id="${escapeHtml(session._id)}">
                    <div class="session-row-thumb">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                    </div>
                    <div class="session-row-text">
                        <div class="session-row-title">${escapeHtml(session.title || "")}</div>
                        <div class="session-row-subtitle">${escapeHtml(sessionSubtitle(session))}</div>
                    </div>
                    <div class="session-row-radio ${selectedSession?._id === session._id ? "session-row-radio--checked" : ""}"></div>
                </div>
            `).join("");

            list.querySelectorAll(".session-row").forEach(el => {
                el.addEventListener("click", () => {
                    const session = pastSessions.find(s => s._id === el.getAttribute("data-id"));
                    if (session) selectSession(session);
                });
            });
        }

        if (typeof applyTranslations === "function") applyTranslations(list);
    }

    async function fetchPastSessions() {
        renderSessionList("loading");
        try {
            // GET /users/{userId}/session-history?pastOnly=true — merged
            // host + attendee history, already filtered to past-only and
            // sorted by session date descending server-side.
            const res = await fetch(`${BASE_URL}/users/${userId}/session-history?limit=20&offset=0&pastOnly=true`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (!res.ok) throw new Error("Failed to load past sessions");
            const json = await res.json();
            const items = Array.isArray(json?.data?.sessions) ? json.data.sessions : [];

            pastSessions = items
                .map(item => item.session)
                .filter(Boolean)
                .map(s => ({
                    _id: s._id,
                    title: s.title || "",
                    startTime: s.startTime,
                    level: s.level || ""
                }));
        } catch (err) {
            console.error("Failed to load past sessions:", err);
            pastSessions = null;
            renderSessionList("error");
            return;
        }
        renderSessionList();
    }

    window.openSessionPicker = function () {
        document.getElementById("sessionSheetOverlay").hidden = false;
        document.body.style.overflow = "hidden";

        if (pastSessions === null) {
            fetchPastSessions();
        } else {
            renderSessionList();
        }
    };

    window.closeSessionPicker = function () {
        document.getElementById("sessionSheetOverlay").hidden = true;
        document.body.style.overflow = "";
    };

    function selectSession(session, opts) {
        selectedSession = session;
        if (!opts?.preset) hasUnsavedChanges = true;
        closeSessionPicker();

        document.getElementById("sessionTrigger").hidden = true;

        const chip = document.getElementById("sessionChip");
        chip.hidden = false;
        document.getElementById("sessionChipTitle").textContent = session.title || "";
        document.getElementById("sessionChipDate").textContent = sessionSubtitle(session);
    }

    window.clearSelectedSession = function () {
        selectedSession = null;
        hasUnsavedChanges = true;

        document.getElementById("sessionChip").hidden = true;
        document.getElementById("sessionTrigger").hidden = false;
    };

    async function applyPresetSession() {
        if (!presetSessionId) return;
        try {
            const res = await fetch(`${BASE_URL}/reading-sessions/${encodeURIComponent(presetSessionId)}?locale=en_US`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (!res.ok) return;
            const s = (await res.json())?.data;
            if (!s || selectedSession) return; // user already picked something meanwhile
            selectSession({ _id: s._id, title: s.title || "", startTime: s.startTime, level: s.level || "" }, { preset: true });
        } catch (err) {
            console.error("Failed to preset session:", err);
        }
    }

    /* ---------------- Location (city) ---------------- */

    function renderLocation() {
        const input = document.getElementById("locationInput");
        const editing = !input.hidden;
        document.getElementById("locationTrigger").hidden = editing || !!postCity;
        document.getElementById("locationChip").hidden = editing || !postCity;
        document.getElementById("locationChipText").textContent = postCity;
    }

    window.editLocation = function () {
        const input = document.getElementById("locationInput");
        input.value = postCity;
        input.hidden = false;
        renderLocation();
        input.focus();
    };

    window.commitLocation = function () {
        const input = document.getElementById("locationInput");
        if (input.hidden) return;
        const value = input.value.trim().slice(0, 60);
        if (value !== postCity) locationTouched = hasUnsavedChanges = true;
        postCity = value;
        input.hidden = true;
        renderLocation();
    };

    window.onLocationKeydown = function (e) {
        if (e.key === "Enter") {
            e.preventDefault();
            commitLocation();
        } else if (e.key === "Escape") {
            const input = document.getElementById("locationInput");
            input.hidden = true;
            renderLocation();
        }
    };

    window.clearLocation = function () {
        postCity = "";
        locationTouched = hasUnsavedChanges = true;
        renderLocation();
    };

    async function detectCity() {
        try {
            const res = await fetch(`${BASE_URL}/geo/city`, { headers: { "X-API-KEY": API_KEY } });
            if (!res.ok) return;
            const json = await res.json();
            const geo = json?.data;
            if (!geo?.city || locationTouched || postCity) return;
            postCity = [geo.city, geo.country].filter(Boolean).join(", ").slice(0, 60);
            if (document.getElementById("locationInput").hidden) renderLocation();
        } catch (err) {
            // detection is best-effort; the user can still add a location
        }
    }

    async function uploadPhoto(file) {
        const resized = await resizeImage(file);
        const formData = new FormData();
        formData.append("photo", resized, "photo.jpg");

        const res = await fetch(`${BASE_URL}/users/${userId}/learnings/photo`, {
            method: "POST",
            headers: { "X-API-KEY": API_KEY },
            body: formData
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err?.result?.message?.join?.(", ") || err?.message || "Photo upload failed");
        }

        const json = await res.json();
        return json?.data?.photoUrl;
    }

    /* ---------------- Editing your own post ---------------- */

    async function loadPostToEdit() {
        const title = document.getElementById("composeTitle");
        title.setAttribute("data-i18n", "editPost");
        title.textContent = tr("editPost", "Edit post");
        document.title = `${tr("editPost", "Edit post")} | Lingping Club`;
        const postBtn = document.getElementById("postBtn");
        postBtn.setAttribute("data-i18n", "editPostSave");
        postBtn.textContent = postLabel();

        const cards = document.querySelectorAll(".share-card");
        cards.forEach(card => { card.hidden = true; });
        let problem = tr("editPostLoadError", "Couldn't load your post. Please try again.");
        try {
            const res = await fetch(`${BASE_URL}/feed/${encodeURIComponent(editPostId)}?userId=${encodeURIComponent(userId)}`, { headers: { "X-API-KEY": API_KEY } });
            if (res.status === 404) problem = tr("feedPostNotFound", "This post could not be found.");
            if (!res.ok) throw new Error(`GET /feed/:id failed: ${res.status}`);
            const post = (await res.json())?.data;
            if (!post) throw new Error("Empty post");
            if (post.author?._id !== userId) {
                problem = tr("editPostNotYours", "You can only edit your own posts.");
                throw new Error("Not the author");
            }
            editing = post;
        } catch (err) {
            console.error("Failed to load the post to edit:", err);
            showError(problem);
            return;
        }

        cards.forEach(card => { card.hidden = false; });
        document.getElementById("thoughtsInput").value = editing.thoughts || "";
        pendingPhotos = (editing.photoUrls || []).map(url => ({ url, previewUrl: url }));
        renderPhotoGrid();
        postCity = editing.city || "";
        renderLocation();
        if (editing.session) selectSession(editing.session, { preset: true });
    }

    async function saveEdit(thoughts, photoUrls) {
        commitLocation();
        const body = { thoughts, photoUrls, city: postCity || null };
        const sessionId = selectedSession?._id || null;
        if (sessionId !== (editing.session?._id || null)) body.sessionId = sessionId;

        const res = await fetch(`${BASE_URL}/users/${userId}/learnings/${encodeURIComponent(editPostId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", "X-API-KEY": API_KEY },
            body: JSON.stringify(body)
        });
        if (!res.ok) {
            const json = await res.json().catch(() => ({}));
            throw Object.assign(new Error(`PATCH post failed: ${res.status}`), { code: json?.result?.error });
        }
        // The pages behind this one must not show the old text.
        try {
            if (JSON.parse(localStorage.getItem("selectedFeedPost") || "null")?._id === editPostId) localStorage.removeItem("selectedFeedPost");
            sessionStorage.setItem("feedPostEditedAt", String(Date.now()));
        } catch (err) { }
    }

    window.submitPost = async function () {
        if (isSubmitting) return;
        clearError();

        const thoughts = document.getElementById("thoughtsInput").value.trim();
        if (!thoughts && pendingPhotos.length === 0) return;

        isSubmitting = true;
        const postBtn = document.getElementById("postBtn");
        postBtn.disabled = true;
        postBtn.textContent = editPostId ? tr("editPostSaving", "Saving…") : tr("posting", "Posting…");

        try {
            const photoUrls = [];
            for (const p of pendingPhotos) {
                // Kept on the photo, so trying again after an error doesn't upload it twice.
                if (!p.url) p.url = await uploadPhoto(p.file);
                photoUrls.push(p.url);
            }
            if (editPostId) {
                await saveEdit(thoughts, photoUrls);
                leave();
                return;
            }

            const body = {
                thoughts,
                wordsLearned: [""],
                photoUrls
            };
            if (selectedSession) {
                body.sessionId = selectedSession._id;
            }
            commitLocation();
            if (postCity) {
                body.city = postCity;
            }

            const res = await fetch(`${BASE_URL}/users/${userId}/learnings`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-KEY": API_KEY
                },
                body: JSON.stringify(body)
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err?.result?.message?.join?.(", ") || err?.message || "Failed to post");
            }

            leave();

        } catch (err) {
            console.error("Failed to post to feed:", err);
            showError(editPostId
                ? tr(err.code === "POST_NOT_YOURS" ? "editPostNotYours" : "editPostFailed", "Couldn't save your changes. Please try again.")
                : err.message || tr("postFailed", "Failed to post. Please try again."));
            isSubmitting = false;
            postBtn.textContent = postLabel();
            updatePostButtonState();
        }
    };

    window.handleCancel = function () {
        if (hasUnsavedChanges) {
            const confirmLeave = confirm(editPostId ? tr("editPostDiscard", "Discard your changes?") : tr("unsavedChangesConfirm", "Discard this post?"));
            if (!confirmLeave) return;
        }
        leave();
    };

    window.addEventListener("beforeunload", (e) => {
        if (hasUnsavedChanges) {
            e.preventDefault();
            e.returnValue = "";
        }
    });

    updatePostButtonState();
    renderLocation();
    if (editPostId) {
        loadPostToEdit();
    } else {
        detectCity();
        applyPresetSession();
    }
})();

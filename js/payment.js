// payment.js

(function () {

    const PENDING_PLAN_KEY = "pendingPlanId";
    const PENDING_PREPAYMENT_SESSION_KEY = "pendingSessionIdToBookBeforeCompletePayment";

    function getPlatform() {
        return /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? "mobile" : "web";
    }

    // Every purchase starts here. Monthly and longer plans go through
    // "I agree to learn and to host." (host-agreement.html) first, which then
    // calls Payment.pay().
    async function startPurchase(subscriptionPlanId) {
        if (window.Auth.isLoggedIn() && await needsAgreement(subscriptionPlanId)) {
            // Not pending any more: coming back to the plans must not start it again.
            localStorage.removeItem(PENDING_PLAN_KEY);
            window.location.href = `host-agreement.html?planId=${encodeURIComponent(subscriptionPlanId)}`;
            return;
        }
        await createPayment(subscriptionPlanId);
    }

    // When it can't be checked, ask: nobody should skip it because of an error.
    async function needsAgreement(subscriptionPlanId) {
        const { BASE_URL, API_KEY } = window.CONFIG;
        try {
            const res = await fetch(`${BASE_URL}/hosting/agreement?planId=${encodeURIComponent(subscriptionPlanId)}`, {
                headers: { "X-API-KEY": API_KEY }
            });
            if (!res.ok) throw new Error(`GET /hosting/agreement failed: ${res.status}`);
            return (await res.json()).data.needed !== false;
        } catch (err) {
            console.error(err);
            return true;
        }
    }

    async function createPayment(subscriptionPlanId) {

        // 0️⃣ If not logged in → remember plan + redirect
        if (!window.Auth.isLoggedIn()) {
            localStorage.setItem(PENDING_PLAN_KEY, subscriptionPlanId);
            window.location.href = "../login.html";
            return;
        }

        const { userId } = window.Auth.getUser();
        const { BASE_URL, API_KEY } = window.CONFIG;

        try {

            const paymentPayload = {
                userId,
                subscriptionPlanId,
                quantity: 1,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                platform: getPlatform(),
            };

            const pendingSessionIdToBook = getPrePaymentPendingSessionId()

            if (pendingSessionIdToBook) {
                paymentPayload.pendingSessionIdToBook = pendingSessionIdToBook;
            }

            const response = await fetch(`${BASE_URL}/payments`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-KEY": API_KEY
                },
                body: JSON.stringify(paymentPayload)
            });

            const result = await response.json();
            console.log("Payment response:", result);

            if (result.status && result.data?.paymentUrl) {

                // clear pending plan
                localStorage.removeItem(PENDING_PLAN_KEY);

                // clear pending session after payment is created successfully
                localStorage.removeItem(PENDING_PREPAYMENT_SESSION_KEY);

                window.location.href = result.data.paymentUrl;
            } else {
                throw new Error(result.message || "Payment failed");
            }

        } catch (error) {
            console.error("Payment error:", error);
            alert("Unable to start payment.");
        }
    }

    function getPrePaymentPendingSessionId() {
        const data = localStorage.getItem(PENDING_PREPAYMENT_SESSION_KEY);

        if (!data) return null;

        const parsed = JSON.parse(data);

        if (Date.now() > parsed.expiresAt) {
            localStorage.removeItem(PENDING_PREPAYMENT_SESSION_KEY);
            return null;
        }

        return parsed.sessionId;
    }

    // 🔥 Auto-run after login if there is pending plan
    async function checkPendingPayment() {

        const pendingPlanId = localStorage.getItem(PENDING_PLAN_KEY);

        if (pendingPlanId && window.Auth.isLoggedIn()) {
            startPurchase(pendingPlanId);
        }
    }

    // expose global
    window.buyPlan = function (planId) {
        startPurchase(planId);
    };
    window.Payment = { pay: createPayment };

    // run on page load
    document.addEventListener("DOMContentLoaded", checkPendingPayment);

})();
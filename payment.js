const paymentForm = document.getElementById("paymentForm");
const paymentAuthStatus = document.getElementById("paymentAuthStatus");
const paymentEntitlement = document.getElementById("paymentEntitlement");
const paymentHistory = document.getElementById("paymentHistory");
const paymentHistoryList = document.getElementById("paymentHistoryList");
let paymentSession = null;

function setPaymentStatus(message, isError = false) {
  const status = document.getElementById("paymentFormStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function formatPaymentDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : new Intl.DateTimeFormat("en-KE", { dateStyle: "medium" }).format(date);
}

function renderPaymentHistory(rows) {
  paymentHistoryList.replaceChildren();
  if (!rows.length) {
    paymentHistory.hidden = true;
    return;
  }

  paymentHistory.hidden = false;
  rows.forEach(row => {
    const item = document.createElement("article");
    item.className = "payment-history-item";
    const top = document.createElement("div");
    top.className = "payment-history-top";
    const reference = document.createElement("strong");
    reference.textContent = row.mpesa_reference;
    const badge = document.createElement("span");
    badge.className = `payment-badge ${row.status}`;
    badge.textContent = row.status;
    top.append(reference, badge);

    const details = document.createElement("span");
    details.textContent = `KSh ${row.amount_kes} · ${formatPaymentDate(row.payment_date)}`;
    item.append(top, details);
    if (row.status === "verified" && row.expires_at) {
      const expiry = document.createElement("span");
      expiry.textContent = `Access through ${formatPaymentDate(row.expires_at)}`;
      item.append(expiry);
    }
    paymentHistoryList.append(item);
  });
}

async function loadPaymentPage() {
  const { data: { session }, error: sessionError } = await tayariClient.auth.getSession();
  if (sessionError) {
    paymentAuthStatus.textContent = `Unable to check sign-in: ${sessionError.message}`;
    paymentAuthStatus.classList.add("is-error");
    return;
  }

  paymentSession = session;
  if (!session) {
    paymentAuthStatus.hidden = false;
    paymentAuthStatus.classList.remove("is-error");
    paymentForm.hidden = true;
    paymentEntitlement.hidden = true;
    paymentHistory.hidden = true;
    return;
  }

  paymentAuthStatus.hidden = true;
  paymentForm.hidden = false;
  paymentEntitlement.hidden = true;
  paymentEntitlement.classList.remove("is-error");
  document.getElementById("paymentSignedInEmail").textContent = `Submitting as ${session.user.email || "your Tayari Kenya account"}`;
  const dateInput = paymentForm.elements.payment_date;
  const today = new Date();
  dateInput.max = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const { data: hasAccess, error: accessError } = await tayariClient.rpc("has_active_tayari_subscription");
  if (accessError) {
    paymentEntitlement.textContent = `Unable to check subscription status: ${accessError.message}`;
    paymentEntitlement.classList.add("is-error");
    paymentEntitlement.hidden = false;
  } else if (hasAccess) {
    const active = document.createElement("span");
    active.textContent = "Your workspace subscription is active. ";
    const link = document.createElement("a");
    link.href = "dashboard.html";
    link.textContent = "Open dashboard →";
    paymentEntitlement.replaceChildren(active, link);
    paymentEntitlement.hidden = false;
  }

  const { data: rows, error: requestsError } = await tayariClient
    .from("subscription_payments")
    .select("id, plan_code, amount_kes, mpesa_reference, payment_date, status, submitted_at, expires_at")
    .eq("owner_id", session.user.id)
    .order("submitted_at", { ascending: false });

  if (requestsError) {
    paymentEntitlement.textContent = `Unable to load payment history: ${requestsError.message}`;
    paymentEntitlement.classList.add("is-error");
    paymentEntitlement.hidden = false;
    return;
  }

  renderPaymentHistory(rows || []);
  const pendingRequest = (rows || []).some(row => row.status === "pending");
  if (pendingRequest) {
    paymentForm.hidden = true;
    paymentEntitlement.textContent = "You already have a payment awaiting review. A new request can be submitted after it has been reviewed.";
    paymentEntitlement.hidden = false;
  }
}

paymentForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!paymentSession) {
    setPaymentStatus("Sign in before submitting a payment reference.", true);
    return;
  }
  if (!paymentForm.reportValidity()) return;

  const formData = new FormData(paymentForm);
  const submitButton = paymentForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setPaymentStatus("Submitting your reference…");
  let submitted = false;
  try {
    const reference = String(formData.get("mpesa_reference") || "").trim().toUpperCase();
    const { error } = await tayariClient.from("subscription_payments").insert({
      owner_id: paymentSession.user.id,
      business_name: String(formData.get("business_name") || "").trim(),
      contact_phone: String(formData.get("contact_phone") || "").trim() || null,
      plan_code: "single_eatery_monthly",
      amount_kes: 750,
      mpesa_reference: reference,
      payment_date: formData.get("payment_date")
    });
    if (error) {
      const friendly = error.message?.toLowerCase().includes("duplicate") || error.code === "23505"
        ? "This M-Pesa transaction reference has already been submitted."
        : error.message;
      setPaymentStatus(`We couldn't submit this reference: ${friendly}`, true);
      return;
    }
    submitted = true;
  } catch (error) {
    setPaymentStatus(error instanceof Error ? `We couldn't submit this reference: ${error.message}` : "Unable to submit the payment reference. Please try again.", true);
    return;
  } finally {
    submitButton.disabled = false;
  }

  if (!submitted) return;
  paymentForm.reset();
  const today = new Date();
  paymentForm.elements.payment_date.max = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  setPaymentStatus("Reference submitted. Workspace access unlocks once an admin verifies the payment.");
  paymentForm.hidden = true;
  try {
    await loadPaymentPage();
  } catch (error) {
    paymentForm.hidden = true;
    setPaymentStatus(error instanceof Error
      ? `Reference submitted, but payment status could not refresh: ${error.message}`
      : "Reference submitted, but payment status could not refresh. Please reload.");
  }
});

loadPaymentPage().catch(error => {
  paymentAuthStatus.textContent = error instanceof Error ? error.message : "Unable to load payment details. Please refresh the page.";
  paymentAuthStatus.classList.add("is-error");
});

tayariClient.auth.onAuthStateChange(event => {
  if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
    loadPaymentPage().catch(() => {});
  }
});

const adminLoginView = document.getElementById("adminLoginView");
const adminLoginForm = document.getElementById("adminLoginForm");
const adminPanel = document.getElementById("adminPanel");
const adminStatus = document.getElementById("adminStatus");
const adminRequestList = document.getElementById("adminRequestList");
const adminHelpList = document.getElementById("adminHelpList");
const adminEateriesList = document.getElementById("adminEateriesList");
const paymentFilter = document.getElementById("paymentFilter");
const adminSwitchAccount = document.getElementById("adminSwitchAccount");
let adminRequests = [];
let adminHelpRequests = [];
let adminEateries = [];
let currentAdmin = null;

function setAdminStatus(message, isError = false) {
  if (!adminStatus) return;
  adminStatus.textContent = message;
  adminStatus.classList.toggle("is-error", isError);
  adminStatus.hidden = !message;
}

function detail(label, value) {
  const wrapper = document.createElement("div");
  const title = document.createElement("small");
  title.textContent = label;
  const content = document.createElement("strong");
  content.textContent = value || "Not provided";
  wrapper.append(title, content);
  return wrapper;
}

function formatAdminDate(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : new Intl.DateTimeFormat("en-KE", { dateStyle: "medium" }).format(date);
}

function createPaymentCard(payment) {
  const card = document.createElement("article");
  card.className = "admin-payment-card";

  const header = document.createElement("div");
  header.className = "admin-payment-head";
  const business = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = payment.business_name;
  const reference = document.createElement("p");
  reference.textContent = `M-Pesa reference: ${payment.mpesa_reference}`;
  business.append(title, reference);
  const badge = document.createElement("span");
  badge.className = `payment-badge ${payment.status}`;
  badge.textContent = payment.status;
  header.append(business, badge);

  const details = document.createElement("div");
  details.className = "admin-payment-details";
  details.append(
    detail("Contact phone", payment.contact_phone),
    detail("Plan", "Single eatery · monthly"),
    detail("Amount submitted", `KSh ${payment.amount_kes}`),
    detail("Payment date", formatAdminDate(payment.payment_date)),
    detail("Submitted", formatAdminDate(payment.submitted_at)),
    detail("Access expiry", payment.expires_at ? formatAdminDate(payment.expires_at) : "Not active")
  );
  card.append(header, details);

  if (payment.status === "pending") {
    const actions = document.createElement("div");
    actions.className = "admin-payment-actions";
    const verify = document.createElement("button");
    verify.className = "button";
    verify.type = "button";
    verify.dataset.review = "verify";
    verify.dataset.paymentId = payment.id;
    verify.textContent = "Verify and unlock 1 month";
    const reject = document.createElement("button");
    reject.className = "button button-secondary";
    reject.type = "button";
    reject.dataset.review = "reject";
    reject.dataset.paymentId = payment.id;
    reject.textContent = "Reject reference";
    actions.append(verify, reject);
    card.append(actions);
  }
  return card;
}

function renderPayments() {
  const filter = paymentFilter.value;
  const visible = filter === "all" ? adminRequests : adminRequests.filter(payment => payment.status === filter);
  adminRequestList.replaceChildren();
  const pendingLen = adminRequests.filter(p => p.status === "pending").length;
  const verifiedLen = adminRequests.filter(p => p.status === "verified").length;
  document.getElementById("pendingCount").textContent = `${pendingLen} awaiting review`;
  document.getElementById("adminKpiPending").textContent = String(pendingLen);
  document.getElementById("adminKpiVerified").textContent = String(verifiedLen);

  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = filter === "pending" ? "No payments are awaiting review." : "No payment requests in this view.";
    adminRequestList.append(empty);
    return;
  }
  visible.forEach(payment => adminRequestList.append(createPaymentCard(payment)));
}

function renderHelpAdmin() {
  if (!adminHelpList) return;
  document.getElementById("adminKpiHelp").textContent = String(adminHelpRequests.length);
  adminHelpList.replaceChildren();
  if (!adminHelpRequests.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No vendor support requests yet.";
    adminHelpList.append(empty);
    return;
  }
  adminHelpRequests.forEach(req => {
    const card = document.createElement("article");
    card.className = "admin-payment-card";
    const head = document.createElement("div");
    head.className = "admin-payment-head";
    const left = document.createElement("div");
    const h3 = document.createElement("h3");
    h3.textContent = req.service;
    const p = document.createElement("p");
    p.textContent = req.details || "No additional details provided.";
    left.append(h3, p);
    const badge = document.createElement("span");
    badge.className = `payment-badge ${req.status === "closed" ? "verified" : req.status === "contacted" ? "pending" : ""}`;
    badge.textContent = req.status;
    head.append(left, badge);

    const meta = document.createElement("div");
    meta.className = "admin-payment-details";
    meta.append(
      detail("Submitted", formatAdminDate(req.created_at)),
      detail("Owner ID", req.owner_id.slice(0, 8) + "…"),
      detail("Eatery ID", req.eatery_id ? req.eatery_id.slice(0, 8) + "…" : "Not linked")
    );
    card.append(head, meta);
    adminHelpList.append(card);
  });
}

function renderEateriesAdmin() {
  if (!adminEateriesList) return;
  document.getElementById("adminKpiEateries").textContent = String(adminEateries.length);
  adminEateriesList.replaceChildren();
  if (!adminEateries.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No eateries registered yet.";
    adminEateriesList.append(empty);
    return;
  }
  const seatLabels = ["Up to 5 seats", "6–20 seats", "21–50 seats", "Over 50 seats"];
  adminEateries.forEach(eatery => {
    const card = document.createElement("article");
    card.className = "admin-payment-card";
    const head = document.createElement("div");
    head.className = "admin-payment-head";
    const left = document.createElement("div");
    const h3 = document.createElement("h3");
    h3.textContent = eatery.name || "Unnamed eatery";
    const p = document.createElement("p");
    p.textContent = `${eatery.business_type} · ${eatery.subcounty || "Sub-county not set"}`;
    left.append(h3, p);
    const badge = document.createElement("span");
    badge.className = "payment-badge";
    badge.textContent = seatLabels[eatery.seat_band] || "Configured";
    head.append(left, badge);

    const flags = [
      eatery.serves_alcohol ? "Alcohol" : "",
      eatery.plays_music ? "Music" : "",
      eatery.needs_tourism_licence ? "TRA" : ""
    ].filter(Boolean).join(", ") || "Standard";

    const meta = document.createElement("div");
    meta.className = "admin-payment-details";
    meta.append(
      detail("Owner phone", eatery.owner_phone),
      detail("Food handlers", String(eatery.food_handlers || 4)),
      detail("Special licences", flags)
    );
    card.append(head, meta);
    adminEateriesList.append(card);
  });
}

async function loadAdminRequests() {
  setAdminStatus("Loading portal data…");
  const [paymentsRes, helpRes, eateriesRes] = await Promise.all([
    tayariClient
      .from("subscription_payments")
      .select("id, owner_id, business_name, contact_phone, plan_code, amount_kes, mpesa_reference, payment_date, status, submitted_at, reviewed_at, reviewed_by, expires_at")
      .order("submitted_at", { ascending: false }),
    tayariClient
      .from("help_requests")
      .select("id, owner_id, eatery_id, service, details, status, created_at")
      .order("created_at", { ascending: false }),
    tayariClient
      .from("eateries")
      .select("id, name, subcounty, business_type, seat_band, owner_phone, food_handlers, serves_alcohol, plays_music, needs_tourism_licence, created_at")
      .order("created_at", { ascending: false })
  ]);

  if (paymentsRes.error) {
    setAdminStatus(`Unable to load payment requests: ${paymentsRes.error.message}`, true);
    return false;
  }
  adminRequests = paymentsRes.data || [];
  adminHelpRequests = helpRes.data || [];
  adminEateries = eateriesRes.data || [];
  renderPayments();
  renderHelpAdmin();
  renderEateriesAdmin();
  setAdminStatus("Portal data loaded. Confirm each M-Pesa reference before verifying.");
  return true;
}

async function showAdminPortal(session) {
  const { data: isAdmin, error } = await tayariClient.rpc("is_tayari_admin");
  if (error) {
    setAdminStatus(`Unable to verify administrator access: ${error.message}`, true);
    return;
  }
  if (!isAdmin) {
    currentAdmin = null;
    adminLoginView.hidden = false;
    adminPanel.hidden = true;
    if (adminSwitchAccount) adminSwitchAccount.hidden = false;
    setAdminStatus(`Signed in as ${session.user.email || "another account"}, which is not authorized for the Tayari Kenya admin portal. Sign out or sign in with the administrator account.`, true);
    return;
  }

  currentAdmin = session.user;
  if (adminSwitchAccount) adminSwitchAccount.hidden = true;
  adminLoginView.hidden = true;
  adminPanel.hidden = false;
  document.getElementById("adminIdentity").textContent = `Signed in as ${currentAdmin.email || "authorized administrator"}`;
  await loadAdminRequests();
}

document.querySelectorAll("[data-admin-tab]").forEach(tabBtn => {
  tabBtn.addEventListener("click", () => {
    const target = tabBtn.dataset.adminTab;
    document.querySelectorAll("[data-admin-tab]").forEach(btn => {
      const active = btn === tabBtn;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.getElementById("adminPaymentsTab").hidden = target !== "payments";
    document.getElementById("adminHelpTab").hidden = target !== "help";
    document.getElementById("adminEateriesTab").hidden = target !== "eateries";
  });
});

adminLoginForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!adminLoginForm.reportValidity()) return;

  const submitButton = adminLoginForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setAdminStatus("Signing in…");
  const formData = new FormData(adminLoginForm);
  try {
    const { data, error } = await tayariClient.auth.signInWithPassword({
      email: String(formData.get("email") || "").trim(),
      password: String(formData.get("password") || "")
    });
    if (error) {
      setAdminStatus(`Sign-in failed: ${error.message}`, true);
      return;
    }
    adminLoginForm.reset();
    await showAdminPortal(data.session);
  } catch (error) {
    setAdminStatus(error instanceof Error ? `Sign-in failed: ${error.message}` : "Unable to sign in. Please try again.", true);
  } finally {
    submitButton.disabled = false;
  }
});

if (adminSwitchAccount) {
  adminSwitchAccount.addEventListener("click", async () => {
    try {
      const { error } = await tayariClient.auth.signOut();
      if (error) throw error;
      adminSwitchAccount.hidden = true;
      setAdminStatus("Signed out of previous account. Enter administrator credentials above.");
    } catch (error) {
      setAdminStatus(error instanceof Error ? `Unable to sign out: ${error.message}` : "Unable to sign out.", true);
    }
  });
}

document.getElementById("refreshPayments").addEventListener("click", () => {
  loadAdminRequests().catch(error => {
    setAdminStatus(error instanceof Error ? error.message : "Unable to refresh portal data.", true);
  });
});
paymentFilter.addEventListener("change", renderPayments);

adminRequestList.addEventListener("click", async event => {
  const button = event.target.closest("button[data-review]");
  if (!button || !currentAdmin) return;
  const decision = button.dataset.review;
  const prompt = decision === "verify"
    ? "Verify this payment? This grants one month of workspace access."
    : "Reject this payment reference? The vendor can submit another reference.";
  if (!window.confirm(prompt)) return;

  button.disabled = true;
  setAdminStatus(decision === "verify" ? "Verifying payment…" : "Rejecting payment…");
  try {
    const { error } = await tayariClient.rpc("admin_review_subscription_payment", {
      payment_id: button.dataset.paymentId,
      decision
    });
    if (error) {
      setAdminStatus(`Unable to review this payment: ${error.message}`, true);
      button.disabled = false;
      return;
    }
  } catch (error) {
    setAdminStatus(error instanceof Error ? `Unable to review this payment: ${error.message}` : "Unable to review this payment.", true);
    button.disabled = false;
    return;
  }

  const completedMessage = decision === "verify"
    ? "Payment verified. One month of vendor workspace access has been granted."
    : "Payment rejected. The vendor can submit a new reference.";
  try {
    const refreshed = await loadAdminRequests();
    if (refreshed) {
      setAdminStatus(completedMessage);
    } else {
      setAdminStatus(`${completedMessage} The request list could not refresh; use Refresh to reload it.`, true);
    }
  } catch (error) {
    setAdminStatus(`${completedMessage} The request list could not refresh: ${error instanceof Error ? error.message : "use Refresh to try again."}`, true);
  }
});

document.getElementById("adminSignOut").addEventListener("click", async () => {
  try {
    const { error } = await tayariClient.auth.signOut();
    if (error) {
      setAdminStatus(`Unable to sign out: ${error.message}`, true);
      return;
    }
    currentAdmin = null;
    adminPanel.hidden = true;
    adminLoginView.hidden = false;
    if (adminSwitchAccount) adminSwitchAccount.hidden = true;
    setAdminStatus("Signed out.");
  } catch (error) {
    setAdminStatus(error instanceof Error ? `Unable to sign out: ${error.message}` : "Unable to sign out.", true);
  }
});

tayariClient.auth.getSession().then(({ data: { session }, error }) => {
  if (error) {
    setAdminStatus(`Unable to check the current sign-in: ${error.message}`, true);
    return;
  }
  if (session) return showAdminPortal(session);
}).catch(error => {
  setAdminStatus(error instanceof Error ? error.message : "Unable to initialize the admin portal.", true);
});

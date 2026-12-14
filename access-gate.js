const vendorWorkspace = document.getElementById("vendorWorkspace");
const workspaceAccess = document.getElementById("workspaceAccess");
let accessCheckInProgress = false;

function currentWorkspaceFile() {
  const file = location.pathname.split("/").pop();
  return file && file.endsWith(".html") ? file : "dashboard.html";
}

function showWorkspaceAccess(title, message, linkText, href, secondaryText, secondaryHref) {
  vendorWorkspace.hidden = true;
  workspaceAccess.hidden = false;
  const heading = workspaceAccess.querySelector("h1");
  const description = workspaceAccess.querySelector(".access-guard-message") || workspaceAccess.querySelector("p:last-of-type");
  if (heading) heading.textContent = title;
  if (description) description.textContent = message;

  let actions = workspaceAccess.querySelector(".access-guard-actions");
  if (!actions) {
    workspaceAccess.querySelectorAll("a.button").forEach(a => a.remove());
    actions = document.createElement("div");
    actions.className = "button-row access-guard-actions";
    workspaceAccess.append(actions);
  }
  actions.replaceChildren();

  if (linkText && href) {
    const link = document.createElement("a");
    link.className = "button";
    link.href = href;
    link.textContent = linkText;
    actions.append(link);
  }
  if (secondaryText && secondaryHref) {
    const secondary = document.createElement("a");
    secondary.className = "button button-secondary";
    secondary.href = secondaryHref;
    secondary.textContent = secondaryText;
    actions.append(secondary);
  }
}

async function checkWorkspaceAccess() {
  if (accessCheckInProgress) return;
  accessCheckInProgress = true;
  try {
    const { data: { session }, error: sessionError } = await tayariClient.auth.getSession();
    if (sessionError) {
      showWorkspaceAccess("Unable to check your sign-in", sessionError.message, "Refresh page", location.href);
      return;
    }
    if (!session) {
      const targetUrl = `account.html?next=${encodeURIComponent(currentWorkspaceFile())}`;
      showWorkspaceAccess(
        "Sign in required",
        "Redirecting you to sign in before opening your vendor workspace…",
        "Continue to sign in",
        targetUrl,
        "Back to home",
        "index.html"
      );
      location.replace(targetUrl);
      return;
    }

    const { data: hasAccess, error: accessError } = await tayariClient.rpc("has_active_tayari_subscription");
    if (accessError) {
      showWorkspaceAccess(
        "We couldn't verify your subscription",
        accessError.message,
        "Try again",
        location.href
      );
      return;
    }

    if (hasAccess) {
      workspaceAccess.hidden = true;
      vendorWorkspace.hidden = false;
      return;
    }

    vendorWorkspace.hidden = true;
    const { data: requests, error: requestError } = await tayariClient
      .from("subscription_payments")
      .select("status, expires_at, submitted_at")
      .eq("owner_id", session.user.id)
      .order("submitted_at", { ascending: false })
      .limit(1);

    if (requestError) {
      showWorkspaceAccess(
        "We couldn't load your payment status",
        requestError.message,
        "Open plans and payment",
        "subscribe.html#activate"
      );
      return;
    }

    const latest = requests?.[0];
    if (latest?.status === "pending") {
      showWorkspaceAccess(
        "Your payment is awaiting review",
        "Your workspace will unlock as soon as an admin verifies your M-Pesa transaction.",
        "View payment status",
        "subscribe.html#activate",
        "My account",
        "account.html"
      );
    } else if (latest?.status === "rejected") {
      showWorkspaceAccess(
        "Your last payment could not be verified",
        "Check your M-Pesa transaction reference and submit a corrected reference or contact Tayari Kenya.",
        "Review payment details",
        "subscribe.html#activate",
        "Contact support",
        "contact.html"
      );
    } else {
      showWorkspaceAccess(
        "An active subscription is required",
        "Submit a payment reference for manual verification to unlock Dashboard, Checklist, Staff records and Business profile.",
        "View plans and submit payment",
        "subscribe.html#activate",
        "My account",
        "account.html"
      );
    }
  } finally {
    accessCheckInProgress = false;
  }
}

function handleWorkspaceAccessCheck() {
  checkWorkspaceAccess().catch(error => {
    showWorkspaceAccess(
      "We couldn't check your access",
      error instanceof Error ? error.message : "Please refresh the page and try again.",
      "Refresh page",
      location.href
    );
  });
}

handleWorkspaceAccessCheck();
window.setInterval(handleWorkspaceAccessCheck, 60_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) handleWorkspaceAccessCheck();
});
tayariClient.auth.onAuthStateChange(event => {
  if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
    handleWorkspaceAccessCheck();
  }
});

const menuButton = document.querySelector(".menu-toggle");
const mainNavigation = document.getElementById("primary-navigation");

if (menuButton && mainNavigation) {
  const setMenuOpen = open => {
    menuButton.setAttribute("aria-expanded", String(open));
    mainNavigation.classList.toggle("is-open", open);
    document.body.classList.toggle("nav-open", open);
  };

  menuButton.addEventListener("click", () => {
    setMenuOpen(menuButton.getAttribute("aria-expanded") !== "true");
  });

  mainNavigation.addEventListener("click", event => {
    if (event.target.closest("a")) setMenuOpen(false);
  });

  document.addEventListener("click", event => {
    if (!event.target.closest(".nav-shell")) {
      setMenuOpen(false);
      document.querySelectorAll(".workspace-menu[open]").forEach(menu => { menu.open = false; });
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
      setMenuOpen(false);
      menuButton.focus();
      return;
    }
    if (event.key === "Escape") {
      const workspaceMenu = document.querySelector(".workspace-menu[open]");
      if (workspaceMenu) {
        workspaceMenu.open = false;
        workspaceMenu.querySelector("summary").focus();
      }
    }
  });
}

// Keep header account & workspace visibility synchronized across every page
function syncHeaderAuthState(session) {
  document.querySelectorAll(".account-link").forEach(link => {
    const labelEl = link.querySelector(".account-link-label") || link;
    if (session) {
      labelEl.textContent = "My account";
      link.classList.add("is-authenticated");
    } else {
      labelEl.textContent = link.dataset.signedOutLabel || "Login / Register";
      link.classList.remove("is-authenticated");
    }
  });
  document.querySelectorAll(".workspace-nav-link").forEach(el => {
    el.hidden = !session;
  });
}

if (typeof tayariClient !== "undefined" && tayariClient?.auth) {
  tayariClient.auth.getSession()
    .then(({ data }) => syncHeaderAuthState(data?.session || null))
    .catch(() => {});
  tayariClient.auth.onAuthStateChange((_event, session) => {
    syncHeaderAuthState(session || null);
  });
}

// Password show/hide toggles
document.addEventListener("click", event => {
  const toggle = event.target.closest("[data-toggle-password]");
  if (!toggle) return;
  const targetId = toggle.dataset.togglePassword;
  const input = document.getElementById(targetId) || toggle.closest(".password-field")?.querySelector("input");
  if (!input) return;
  const reveal = input.type === "password";
  input.type = reveal ? "text" : "password";
  toggle.setAttribute("aria-pressed", String(reveal));
  toggle.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
  toggle.textContent = reveal ? "Hide" : "Show";
});

// Ensure hero & showcase ambient videos play smoothly when motion is allowed
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
document.querySelectorAll("video[autoplay]").forEach(video => {
  if (reducedMotion) {
    video.pause();
    return;
  }
  video.muted = true;
  if (video.paused) {
    video.play().catch(() => {});
  }
});

// Restrained motion graphics: scroll reveals + subtle glass spotlight
if ("IntersectionObserver" in window && !reducedMotion) {
  const revealItems = document.querySelectorAll(
    "main > section:not(.hero), .feature-card, .pillar-card, .step-card, .service-card, .guide-card, .price-card, .media-showcase, .contact-card, .contact-form, .auth-card, .billing-panel, .billing-aside, .doc-vault-showcase"
  );
  const observer = new IntersectionObserver((entries, currentObserver) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      currentObserver.unobserve(entry.target);
    });
  }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });

  revealItems.forEach((element, index) => {
    element.classList.add("reveal");
    element.style.transitionDelay = `${Math.min(index % 4, 3) * 60}ms`;
    observer.observe(element);
  });
}

if (!reducedMotion && window.matchMedia("(pointer: fine)").matches) {
  const spotlightCards = document.querySelectorAll(
    ".readiness-card, .feature-card, .pillar-card, .service-card, .guide-card, .price-card, .metric-float, .doc-vault-visual"
  );
  spotlightCards.forEach(card => {
    card.addEventListener("pointermove", event => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      card.style.setProperty("--my", `${event.clientY - rect.top}px`);
    });
  });
}

// Hero kinetic word cycle
const rotationTrack = document.querySelector(".rotation-track");
if (rotationTrack && !reducedMotion) {
  const items = rotationTrack.querySelectorAll("span");
  if (items.length > 1) {
    let idx = 0;
    window.setInterval(() => {
      idx = (idx + 1) % items.length;
      rotationTrack.style.transform = `translateY(-${idx * 100}%)`;
    }, 2800);
  }
}

const contactForm = document.getElementById("contactForm");
if (contactForm) {
  contactForm.addEventListener("submit", event => {
    event.preventDefault();
    if (!contactForm.reportValidity()) return;
    const formData = new FormData(contactForm);
    const name = String(formData.get("name") || "").trim();
    const business = String(formData.get("business") || "").trim();
    const contact = String(formData.get("contact") || "").trim();
    const body = String(formData.get("message") || "").trim();
    const message = [
      `Hello Tayari Kenya, my name is ${name}.`,
      business ? `Business: ${business}.` : "",
      contact ? `Reply to: ${contact}.` : "",
      "",
      body
    ].filter(Boolean).join("\n");
    const url = `https://wa.me/254713093046?text=${encodeURIComponent(message)}`;
    const fallback = document.getElementById("contactFallback");
    if (fallback) {
      fallback.href = url;
      fallback.hidden = false;
    }
    const status = document.getElementById("contactMessage");
    if (status) status.textContent = "Your draft is ready. WhatsApp should open; if it does not, use the link below.";
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

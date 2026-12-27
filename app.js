/* ===========================================================================
   MadFlows — site interactions (vanilla JS, no dependencies)
   =========================================================================== */
(function () {
  "use strict";

  /* ---- Shared settings (read once when the script loads) ---------------- */
  const THEME_STORAGE_KEY = "mf-theme";
  const NAV_SHADOW_SCROLL_Y = 10;
  const BACK_TO_TOP_SCROLL_Y = 600;
  const COPIED_LABEL_MS = 1400;
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---- Theme toggle (remembers choice) ---------------------------------- */
  applySavedTheme();

  function applySavedTheme() {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);

      if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", savedTheme);
      }
    } catch (storageError) {
      // localStorage can be blocked (private mode, strict settings); keep the default theme.
    }
  }

  function getCurrentTheme() {
    const themeAttribute = document.documentElement.getAttribute("data-theme");

    if (themeAttribute) {
      return themeAttribute;
    }

    const systemPrefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;

    if (systemPrefersDark) {
      return "dark";
    }

    return "light";
  }

  function saveTheme(theme) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (storageError) {
      // Saving is optional; the theme still applies for this page view.
    }
  }

  /* ---- Run after DOM is ready ------------------------------------------- */
  function runWhenDomReady(callback) {
    if (document.readyState !== "loading") {
      callback();
    } else {
      document.addEventListener("DOMContentLoaded", callback);
    }
  }

  runWhenDomReady(function () {
    setUpScrollEffects();
    setUpMobileMenu();
    setUpThemeToggleButton();
    setUpBackToTopButton();
    setUpScrollReveal();
    setUpCopyButtons();
  });

  /* ---- Sticky nav shadow and back-to-top visibility --------------------- */
  function setUpScrollEffects() {
    const nav = document.querySelector(".nav");
    const backToTopButton = document.querySelector(".to-top");

    function updateOnScroll() {
      if (nav) {
        nav.classList.toggle("scrolled", window.scrollY > NAV_SHADOW_SCROLL_Y);
      }

      if (backToTopButton) {
        backToTopButton.classList.toggle("show", window.scrollY > BACK_TO_TOP_SCROLL_Y);
      }
    }

    window.addEventListener("scroll", updateOnScroll, { passive: true });
    updateOnScroll();
  }

  /* ---- Mobile hamburger menu -------------------------------------------- */
  function setUpMobileMenu() {
    const hamburgerButton = document.querySelector(".hamburger");
    const navLinks = document.querySelector(".nav-links");

    if (!hamburgerButton || !navLinks) {
      return;
    }

    hamburgerButton.addEventListener("click", function () {
      const menuIsOpen = navLinks.classList.toggle("open");

      hamburgerButton.setAttribute("aria-expanded", String(menuIsOpen));
    });

    // Close the menu when a link is tapped.
    navLinks.addEventListener("click", function (clickEvent) {
      if (clickEvent.target.tagName === "A") {
        navLinks.classList.remove("open");
        hamburgerButton.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* ---- Theme toggle button ---------------------------------------------- */
  function setUpThemeToggleButton() {
    const themeToggleButton = document.querySelector("[data-theme-toggle]");

    if (!themeToggleButton) {
      return;
    }

    themeToggleButton.addEventListener("click", function () {
      let nextTheme = "dark";

      if (getCurrentTheme() === "dark") {
        nextTheme = "light";
      }

      document.documentElement.setAttribute("data-theme", nextTheme);
      saveTheme(nextTheme);

      let themeAfterNextClick = "dark";

      if (nextTheme === "dark") {
        themeAfterNextClick = "light";
      }

      themeToggleButton.setAttribute("aria-label", "Switch to " + themeAfterNextClick + " mode");
    });
  }

  /* ---- Back-to-top button ----------------------------------------------- */
  function setUpBackToTopButton() {
    const backToTopButton = document.querySelector(".to-top");

    if (!backToTopButton) {
      return;
    }

    backToTopButton.addEventListener("click", function () {
      let scrollBehavior = "smooth";

      if (prefersReducedMotion) {
        scrollBehavior = "auto";
      }

      window.scrollTo({ top: 0, behavior: scrollBehavior });
    });
  }

  /* ---- Scroll-reveal with IntersectionObserver (progressive enhancement) */
  function setUpScrollReveal() {
    const revealElements = Array.prototype.slice.call(document.querySelectorAll(".reveal"));
    const canObserve = "IntersectionObserver" in window;

    if (prefersReducedMotion || !canObserve) {
      revealElements.forEach(function (element) {
        element.classList.add("in");
      });

      return;
    }

    const revealObserver = new IntersectionObserver(revealVisibleElements, {
      threshold: 0.12,
      rootMargin: "0px 0px -8% 0px",
    });

    function revealVisibleElements(entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          revealObserver.unobserve(entry.target);
        }
      });
    }

    revealElements.forEach(function (element) {
      revealObserver.observe(element);
    });
  }

  /* ---- Copy-to-clipboard buttons ---------------------------------------- */
  function setUpCopyButtons() {
    document.querySelectorAll(".copybtn").forEach(function (copyButton) {
      copyButton.addEventListener("click", function () {
        copyTargetText(copyButton);
      });
    });
  }

  function copyTargetText(copyButton) {
    const targetId = copyButton.getAttribute("data-copy");
    const targetElement = document.getElementById(targetId);

    if (!targetElement) {
      return;
    }

    const textToCopy = targetElement.textContent.trim();

    function showCopiedLabel() {
      const originalLabel = copyButton.textContent;

      copyButton.textContent = "Copied ✓";

      setTimeout(function () {
        copyButton.textContent = originalLabel;
      }, COPIED_LABEL_MS);
    }

    // Without the Clipboard API, select the text so the visitor can copy it by hand.
    function selectTextAsFallback() {
      try {
        const textRange = document.createRange();

        textRange.selectNodeContents(targetElement);

        const selection = window.getSelection();

        selection.removeAllRanges();
        selection.addRange(textRange);
        showCopiedLabel();
      } catch (selectionError) {
        // Selecting text is a best-effort fallback; do nothing if it fails.
      }
    }

    const clipboardIsAvailable = navigator.clipboard && navigator.clipboard.writeText;

    if (clipboardIsAvailable) {
      navigator.clipboard.writeText(textToCopy).then(showCopiedLabel).catch(selectTextAsFallback);
    } else {
      selectTextAsFallback();
    }
  }
})();

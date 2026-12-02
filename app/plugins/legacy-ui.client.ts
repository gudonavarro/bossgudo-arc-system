import { iconSvg } from "~/utils/icons";

/*
 * The page script (app/legacy/script.js, about 250 KB) is a separate file
 * that is only downloaded for pages that use it. Login, sign-up and the
 * other public pages never load it.
 */
let legacySource: Promise<string> | null = null;
function loadLegacySource(): Promise<string> {
  legacySource ??= import("../legacy/script.js?raw").then((module) => module.default);
  return legacySource;
}

export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const route = useRoute();
  const auth = useAuth();
  let appIsMounted = false;
  const publicPages = new Set([
    "/login",
    "/admin-login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/logout",
  ]);
  const browserWindow = window as typeof window & {
    __bossGudoNavigate?: (path: string) => Promise<unknown>;
    __bossGudoIcon?: typeof iconSvg;
  };

  browserWindow.__bossGudoNavigate = (path) => router.push(path);
  // The legacy views build HTML strings, so they read icons from here.
  browserWindow.__bossGudoIcon = iconSvg;

  // Start downloading right away when the first page needs the script, so
  // it arrives while the page itself is loading.
  if (!publicPages.has(route.path)) void loadLegacySource();

  let legacyStarting = false;
  async function ensureLegacyUi(path: string) {
    if (
      publicPages.has(path) ||
      legacyStarting ||
      document.querySelector("script[data-legacy-ui]")
    ) {
      return false;
    }

    legacyStarting = true;
    let source: string;
    try {
      source = await loadLegacySource();
    } catch (error) {
      // Allow another try on the next navigation (for example after a
      // dropped connection).
      legacySource = null;
      legacyStarting = false;
      console.error("The page script could not be loaded.", error);
      return false;
    }
    const script = document.createElement("script");
    script.dataset.legacyUi = "true";
    script.textContent = source;
    document.body.append(script);
    const customer = auth.user.value?.role === "customer" ? auth.user.value : null;
    window.dispatchEvent(
      new CustomEvent("app:session-change", { detail: customer }),
    );
    return true;
  }

  router.afterEach(async (route) => {
    if (!appIsMounted) return;

    let start = 0;
    let end = route.path.length;

    while (route.path.charAt(start) === "/") start += 1;
    while (end > start && route.path.charAt(end - 1) === "/") end -= 1;

    const currentPage = route.path.slice(start, end) || "home";
    document.body.dataset.page = currentPage;
    await nextTick();
    const legacyUiStarted = await ensureLegacyUi(route.path);
    if (legacyUiStarted) return;
    window.dispatchEvent(
      new CustomEvent("app:route-change", { detail: currentPage }),
    );
  });

  nuxtApp.hook("app:mounted", () => {
    appIsMounted = true;
    void ensureLegacyUi(route.path);
  });
});

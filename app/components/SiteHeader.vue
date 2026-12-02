<script setup lang="ts">
import type { IconName } from "~/utils/icons";

const route = useRoute();
const { isAuthenticated, isCustomer, user } = useAuth();
const menuOpen = ref(false);

const links: { label: string; to: string; page: string; icon: IconName }[] = [
  { label: "Home", to: "/", page: "home", icon: "house" },
  { label: "About", to: "/about", page: "about", icon: "info" },
  { label: "Shop", to: "/shop", page: "shop", icon: "store" },
  { label: "Bookings", to: "/booking", page: "booking", icon: "calendar-plus" },
];

const logoutTarget = computed(() => ({
  path: "/logout",
  query: { returnTo: route.fullPath },
}));
const isAdmin = computed(
  () => isAuthenticated.value && user.value?.role === "admin",
);
const firstName = computed(() => user.value?.firstName || "Account");
// On the login and sign-up pages the "Log in" button would only reload
// the page the visitor is already on, so it is hidden there.
const onAuthPage = computed(() => ["/login", "/register"].includes(route.path));

watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false;
  },
);
</script>

<template>
  <header class="site-header sticky top-0 z-40 w-full shadow-md">
    <!-- Three areas on large screens: brand (left), links (middle), account (right). -->
    <div class="flex h-18 w-full items-center gap-3 px-4 sm:px-6 lg:grid lg:h-22 lg:grid-cols-[1fr_auto_1fr] lg:px-10 xl:px-14">
      <NuxtLink to="/" class="flex min-w-0 items-center gap-3 rounded-lg" aria-label="BOSSGUDO A.R.C. AQUA FARM home">
        <img
          src="/images/boss-gudo-logo.png"
          alt=""
          class="size-11 shrink-0 rounded-full bg-white p-0.5 lg:size-13"
          width="52"
          height="52"
        >
        <span class="leading-tight">
          <span class="block font-display text-lg font-bold tracking-tight lg:text-xl">BOSSGUDO</span>
          <span class="brand-tagline block text-[0.7rem] font-semibold tracking-[0.16em] uppercase">A.R.C. Aqua Farm</span>
        </span>
      </NuxtLink>

      <nav id="mainNav" class="nav hidden items-center gap-1 lg:flex" aria-label="Main navigation">
        <NuxtLink
          v-for="item in links"
          :key="item.to"
          :to="item.to"
          :data-page="item.page"
          class="nav-link rounded-lg px-4 py-2 text-base font-medium"
        >
          {{ item.label }}
        </NuxtLink>
        <NuxtLink
          v-if="isCustomer"
          to="/mybookings"
          data-page="mybookings"
          class="nav-link inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-base font-medium"
        >
          My Bookings
          <span data-nav-badge class="badge badge-accent badge-sm" hidden />
        </NuxtLink>
      </nav>

      <div class="ml-auto flex items-center justify-end gap-2">
        <template v-if="isCustomer">
          <span class="hidden items-center gap-2 text-sm opacity-80 xl:inline-flex">
            <AppIcon name="user" size="size-4" />
            {{ firstName }}
          </span>
          <NuxtLink :to="logoutTarget" class="nav-btn-outline btn hidden sm:inline-flex">
            <AppIcon name="log-out" size="size-4" />
            Log out
          </NuxtLink>
        </template>
        <template v-else-if="isAdmin">
          <NuxtLink to="/admin" class="nav-btn btn hidden sm:inline-flex">
            <AppIcon name="layout-dashboard" size="size-4" />
            Dashboard
          </NuxtLink>
          <NuxtLink :to="logoutTarget" class="nav-btn-outline btn hidden sm:inline-flex">
            Log out
          </NuxtLink>
        </template>
        <NuxtLink v-else-if="!onAuthPage" to="/login" class="nav-btn btn hidden sm:inline-flex">
          <AppIcon name="log-in" size="size-4" />
          Log in
        </NuxtLink>

        <button
          type="button"
          class="btn btn-square btn-ghost text-inherit lg:hidden"
          :aria-expanded="menuOpen"
          aria-controls="mobileNav"
          :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
          @click="menuOpen = !menuOpen"
        >
          <AppIcon :name="menuOpen ? 'x' : 'menu'" size="size-6" />
        </button>
      </div>
    </div>

    <nav
      v-show="menuOpen"
      id="mobileNav"
      class="nav mobile-nav border-t shadow-lg lg:hidden"
      aria-label="Mobile navigation"
    >
      <ul class="menu w-full gap-1 px-4 py-3 text-base sm:px-6">
        <li v-for="item in links" :key="item.to">
          <NuxtLink :to="item.to" :data-page="item.page" class="py-3">
            <AppIcon :name="item.icon" />
            {{ item.label }}
          </NuxtLink>
        </li>
        <li v-if="isCustomer">
          <NuxtLink to="/mybookings" data-page="mybookings" class="py-3">
            <AppIcon name="clipboard-list" />
            My Bookings
            <span data-nav-badge class="badge badge-accent badge-sm" hidden />
          </NuxtLink>
        </li>
        <li v-if="isAdmin">
          <NuxtLink to="/admin" class="py-3">
            <AppIcon name="layout-dashboard" />
            Admin dashboard
          </NuxtLink>
        </li>
        <li v-if="isAuthenticated || !onAuthPage" class="mobile-nav-divider mt-2 border-t pt-2">
          <NuxtLink v-if="isAuthenticated" :to="logoutTarget" class="py-3">
            <AppIcon name="log-out" />
            Log out
          </NuxtLink>
          <NuxtLink v-else to="/login" class="mobile-login py-3 font-semibold">
            <AppIcon name="log-in" />
            Log in or create an account
          </NuxtLink>
        </li>
      </ul>
    </nav>
  </header>
</template>

<style scoped>
/* Navbar colours come from the site theme (brand green with white text). */
.site-header {
  --nav-bg: var(--color-primary);
  --nav-text: var(--color-primary-content);
  --nav-accent: var(--color-primary-content);
  background: var(--nav-bg);
  color: var(--nav-text);
}

.brand-tagline {
  color: color-mix(in oklab, var(--nav-text) 90%, transparent);
}

/* Desktop links: soft white text, white underline on the current page. */
.nav-link {
  position: relative;
  color: color-mix(in oklab, var(--nav-text) 90%, transparent);
  transition: color 0.15s, background-color 0.15s;
}

.nav-link:hover {
  color: var(--nav-text);
  background: color-mix(in oklab, var(--nav-text) 8%, transparent);
}

.nav-link.router-link-exact-active,
.nav-link.active {
  color: var(--nav-text);
  font-weight: 600;
}

.nav-link.router-link-exact-active::after,
.nav-link.active::after {
  content: "";
  position: absolute;
  right: 1rem;
  bottom: 0.2rem;
  left: 1rem;
  height: 2px;
  border-radius: 2px;
  background: var(--nav-accent);
}

/* Log in / Dashboard button: white fill with green text. */
.nav-btn {
  border-color: var(--nav-text);
  background: var(--nav-text);
  color: var(--nav-bg);
}

.nav-btn:hover {
  border-color: var(--color-base-200);
  background: var(--color-base-200);
}

/* Log out button: outlined so it is less prominent. */
.nav-btn-outline {
  border-color: color-mix(in oklab, var(--nav-text) 45%, transparent);
  background: transparent;
  color: var(--nav-text);
}

.nav-btn-outline:hover {
  border-color: var(--nav-text);
  background: color-mix(in oklab, var(--nav-text) 8%, transparent);
}

/* Mobile menu uses the same green. */
.mobile-nav {
  border-color: color-mix(in oklab, var(--nav-text) 12%, transparent);
  background: var(--nav-bg);
  color: var(--nav-text);
}

.mobile-nav-divider {
  border-color: color-mix(in oklab, var(--nav-text) 12%, transparent);
}

.mobile-nav a.router-link-exact-active,
.mobile-nav a.active {
  background: color-mix(in oklab, var(--nav-text) 10%, transparent);
  font-weight: 600;
}

.mobile-login {
  color: var(--nav-text);
}
</style>

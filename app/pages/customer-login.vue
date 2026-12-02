<script setup lang="ts">
// The customer sign-in page moved to /login. Old links and bookmarks are
// redirected there, keeping any query such as ?next=/booking.
definePageMeta({
  redirect: (to) => ({ path: "/login", query: to.query }),
});
</script>

<template>
  <div />
</template>

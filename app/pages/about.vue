<script setup lang="ts">
// The About page's main photo is drawn by the page script, which the browser
// only discovers late. Preloading starts the download right away.
useHead({
  link: [
    {
      rel: "preload",
      as: "image",
      href: "/images/redclaw-crayfish.webp",
      fetchpriority: "high",
    },
  ],
});
</script>

<template>
  <FeaturePage title="About the Farm" description="Practical Australian Red Claw support for people building or growing a farm.">
    <div class="panel">
      <h2>Farm support that starts with your goals</h2>
      <p>
        BOSSGUDO A.R.C. AQUA FARM offers pond services, setup guidance, and
        farm visits for people interested in Australian Red Claw crayfish.
      </p>
      <p>
        Explore the available services or get in touch through the booking
        page to discuss your requirements and preferred schedule.
      </p>
      <NuxtLink class="btn btn-sm mt-3" to="/booking">Explore booking options</NuxtLink>
    </div>
  </FeaturePage>
</template>

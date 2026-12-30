<script setup lang="ts">
const props = defineProps<{
  title: string;
  description: string;
}>();

const route = useRoute();
const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const closeTarget = computed(() => {
  const from = route.query.from;
  return typeof from === "string" && from.startsWith("/") && !from.startsWith("//")
    ? from
    : "/";
});

onMounted(() => {
  dialog.value?.showModal();
});

function closeDialog() {
  void navigateTo(closeTarget.value);
}
</script>

<template>
  <dialog
    ref="dialog"
    class="fixed inset-0 m-0 grid h-dvh w-screen max-h-none max-w-none place-items-center overflow-hidden border-0 bg-transparent p-2 text-base-content backdrop:bg-neutral/60 sm:p-6"
    :aria-labelledby="`${props.title.toLowerCase().replaceAll(' ', '-')}-title`"
    @cancel.prevent="closeDialog"
    @keydown.esc.prevent="closeDialog"
  >
    <section class="flex max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-2xl sm:max-h-[calc(100dvh-3rem)]">
      <header class="flex shrink-0 items-start justify-between gap-4 border-b border-base-300 px-5 py-4 sm:px-7">
        <div>
          <h1
            :id="`${props.title.toLowerCase().replaceAll(' ', '-')}-title`"
            class="page-title text-2xl sm:text-3xl"
          >
            {{ props.title }}
          </h1>
          <p class="mt-1 text-sm leading-relaxed text-base-content/70 sm:text-base">
            {{ props.description }}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-circle btn-ghost shrink-0"
          aria-label="Close"
          title="Close"
          @click="closeDialog"
        >
          <AppIcon name="x" size="size-5" />
        </button>
      </header>
      <div class="overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
        <slot />
      </div>
    </section>
  </dialog>
</template>

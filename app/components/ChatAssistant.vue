<!--
  Markup for the ARC Inquiry Assistant. Behaviour (open/close, sending
  messages to /api/chatbot/message, rendering answers) is bound by the legacy
  script through the element ids, so the ids must stay unchanged.
-->
<template>
  <div class="chat-assistant">
    <button
      id="chatLaunch"
      class="btn btn-primary fixed right-4 bottom-4 z-50 size-14 gap-2 rounded-full p-0 shadow-lg shadow-primary/25 sm:right-6 sm:bottom-6 sm:h-12 sm:w-auto sm:px-5"
      type="button"
      aria-controls="chatBox"
      aria-expanded="false"
      aria-label="Ask ARC Assistant"
    >
      <AppIcon name="message-circle" size="size-6 sm:size-5" />
      <span class="hidden sm:inline">Ask ARC Assistant</span>
    </button>

    <!-- Opened non-modally with show() so the page stays usable. -->
    <dialog
      id="chatBox"
      class="fixed inset-x-3 top-auto bottom-3 z-50 w-auto max-w-none max-h-none overflow-hidden rounded-box border border-base-300 bg-base-100 text-base-content shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-96"
      aria-labelledby="chatTitle"
    >
      <div class="flex h-full max-h-[min(36rem,calc(100dvh-1.5rem))] flex-col">
        <header class="flex items-center gap-3 bg-primary px-4 py-3 text-primary-content">
          <span class="grid size-9 place-items-center rounded-full bg-primary-content/15">
            <AppIcon name="message-square-text" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 id="chatTitle" class="text-sm font-semibold">ARC Inquiry Assistant</h2>
            <p class="text-xs text-primary-content/90">Answers from the farm FAQs</p>
          </div>
          <button id="chatClose" class="btn btn-square btn-ghost btn-sm text-primary-content hover:bg-primary-content/15" type="button" aria-label="Close assistant">
            <AppIcon name="x" />
          </button>
        </header>

        <div id="chatBody" class="min-h-48 flex-1 space-y-1 overflow-y-auto bg-base-200 p-4" aria-live="polite">
          <div class="chat chat-start">
            <div class="chat-bubble bg-base-100 text-sm text-base-content">
              Hi! Ask me about our Red Claw crayfish, pond setups, bookings, payments, or farm visits.
            </div>
          </div>
        </div>

        <form id="chatForm" class="flex gap-2 border-t border-base-300 p-3">
          <label for="chatText" class="sr-only">Ask a question</label>
          <input
            id="chatText"
            class="input input-sm h-10 flex-1"
            placeholder="Ask about setups, bookings or visits…"
            maxlength="1000"
            autocomplete="off"
            required
          >
          <button class="btn btn-primary btn-square h-10 w-10" type="submit" aria-label="Send message">
            <AppIcon name="send" size="size-4" />
          </button>
        </form>
      </div>
    </dialog>
  </div>
</template>

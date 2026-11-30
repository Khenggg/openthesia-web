<script lang="ts">
  export type IconName =
    | "music"
    | "graduation"
    | "dumbbell"
    | "piano"
    | "gear"
    | "trophy"
    | "medal"
    | "headphones"
    | "play"
    | "pause"
    | "stop"
    | "repeat"
    | "eye"
    | "volume"
    | "folder"
    | "palette"
    | "mic"
    | "clock"
    | "bulb"
    | "star"
    | "check"
    | "back"
    | "chevronDown"
    | "chevronRight"
    | "trash"
    | "download"
    | "upload"
    | "bolt"
    | "globe"
    | "sliders"
    | "layers"
    | "warning";

  interface Props {
    name: IconName;
    size?: number;
    className?: string;
  }

  let { name, size = 16, className = "" }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  class="ui-icon {className}"
  aria-hidden="true"
>
  {#if name === "music"}
    <path d="M9 18V5l12-2v13" fill="none" />
    <circle cx="6" cy="18" r="3" fill="currentColor" stroke="none" />
    <circle cx="18" cy="16" r="3" fill="currentColor" stroke="none" />
  {:else if name === "graduation"}
    <path d="M22 10 12 5 2 10l10 5 10-5z" fill="currentColor" stroke="none" />
    <path d="M6 12v5c3 2.5 9 2.5 12 0v-5" />
    <path d="M22 10v6" />
  {:else if name === "dumbbell"}
    <path d="M6.5 6.5v11M17.5 6.5v11M3 8.5v7M21 8.5v7M6.5 12h11" stroke-width="2.4" />
  {:else if name === "piano"}
    <rect x="2" y="4" width="20" height="16" rx="2.5" />
    <path d="M6 4v9M10 4v9M14 4v9M18 4v9M8 13v7M12 13v7M16 13v7" />
  {:else if name === "gear"}
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.74.05-1.25.43-1.51 1z" />
  {:else if name === "trophy"}
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 4H6v6a6 6 0 0 0 12 0V4z" fill="currentColor" stroke="none" />
  {:else if name === "medal"}
    <circle cx="12" cy="14" r="6" fill="currentColor" stroke="none" />
    <path d="M8.5 3h7L13.5 9h-3L8.5 3z" />
  {:else if name === "headphones"}
    <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
    <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3v5zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3v5z" fill="currentColor" stroke="none" />
  {:else if name === "play"}
    <polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none" />
  {:else if name === "pause"}
    <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
  {:else if name === "stop"}
    <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none" />
  {:else if name === "repeat"}
    <path d="M17 1l4 4-4 4" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  {:else if name === "eye"}
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
    <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
  {:else if name === "volume"}
    <polygon points="11,5 6,9 2,9 2,15 6,15 11,19" fill="currentColor" stroke="none" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
  {:else if name === "folder"}
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" fill="currentColor" stroke="none" />
  {:else if name === "palette"}
    <path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2v-1a2 2 0 0 1 2-2h1.5a4.5 4.5 0 0 0 4.5-4.5C22 6.7 17.5 2 12 2z" />
    <circle cx="8" cy="10" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="7.5" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="16" cy="10" r="1.4" fill="currentColor" stroke="none" />
  {:else if name === "mic"}
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" fill="currentColor" stroke="none" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8" />
  {:else if name === "clock"}
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  {:else if name === "bulb"}
    <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.3 1 2.3h6c0-1 .3-1.7 1-2.3A7 7 0 0 0 12 2z" />
  {:else if name === "star"}
    <polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26" fill="currentColor" stroke="none" />
  {:else if name === "check"}
    <polyline points="20 6 9 17 4 12" stroke-width="2.6" />
  {:else if name === "back"}
    <path d="M19 12H5M12 19l-7-7 7-7" />
  {:else if name === "chevronDown"}
    <polyline points="6 9 12 15 18 9" />
  {:else if name === "chevronRight"}
    <polyline points="9 18 15 12 9 6" />
  {:else if name === "trash"}
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
  {:else if name === "download"}
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
  {:else if name === "upload"}
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
  {:else if name === "bolt"}
    <polygon points="13,2 3,14 12,14 11,22 21,10 12,10" fill="currentColor" stroke="none" />
  {:else if name === "globe"}
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
  {:else if name === "sliders"}
    <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
  {:else if name === "layers"}
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 12 12 17 22 12" />
    <polyline points="2 17 12 22 22 17" />
  {:else}
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  {/if}
</svg>

<style>
  .ui-icon {
    display: inline-block;
    flex-shrink: 0;
    vertical-align: middle;
  }
</style>

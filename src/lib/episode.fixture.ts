export const EPISODE = [
  "Kids' animation episode (Episode 5 style): write the episode script and dialogue",
  "generate the TTS voice track for each character line",
  "generate the character images for each scene",
  "animate the character images with image-to-video into 60 seconds of clips",
  "lip sync the dialogue to the voice track",
  "QC review of every shot for lip sync and continuity",
  "fix rounds for the shots that fail QC",
  "render and encode the final episode",
].join("; ");
export const REQUEST = {
  description: EPISODE,
  volumePerMonth: 4,
  frequency: "ad_hoc" as const,
  sensitivity: "internal" as const,
  budgetUsd: 50,
  minutesPerTask: null,
  hourlyRate: null,
  errorCost: null,
};

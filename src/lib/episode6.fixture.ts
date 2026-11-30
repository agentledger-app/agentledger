/** An Episode 6-style request: about 161 s, two characters, 19 stills, 720p clips of 4–12 s, local OpenCV lip sync. */
export const EPISODE6 = [
  "Kids' animation episode (Episode 6 style, about 161 s, two characters): write the episode script and dialogue",
  "generate the TTS voice track for each character line",
  "generate 19 character stills for the scenes",
  "animate the stills with image-to-video into 720p clips of 4–12 s each",
  "lip sync the dialogue with a local OpenCV script",
  "QC review of every shot for lip sync and continuity",
  "fix rounds for the shots that fail QC",
  "render and encode the final episode",
].join("; ");

export const EPISODE6_REQUEST = {
  description: EPISODE6,
  volumePerMonth: 4,
  frequency: "ad_hoc" as const,
  sensitivity: "internal" as const,
  budgetUsd: 50,
  mediaBudgetUsd: 40,
  minutesPerTask: null,
  hourlyRate: null,
  errorCost: null,
};

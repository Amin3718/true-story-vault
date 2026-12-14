# Phase 3 browser production

- Imported schema-v2 drafts are migrated to schema v3 by the Node episode API. Episode stories are converted into scene-specific layered SVGs and animated on the existing 1080×1920 Canvas renderer.
- Scene durations default proportionally to narration word counts and the requested target duration. Captions are estimated from scene narration and durations, editable, and exportable as SRT/VTT. They are not forced-aligned to a voice recording.
- Optional browser Speech Synthesis is a live preview only. It is not captured into a downloadable narration track. To put narration into a video, upload a user-provided audio recording.
- User narration/music/SFX files are size-limited to 50 MB each and stored as Blobs in IndexedDB in the current browser profile. Episode JSON stores metadata and references, not the file bytes. Re-importing the JSON on another browser requires re-uploading its audio files.
- There is no default music or SFX. Only uploaded files are mixed. If none is uploaded, MP4 audio is silent. The optional WAV mix export contains only those uploaded tracks.
- MP4 export reuses `mp4-muxer` and WebCodecs in the browser. The UI probes available H.264/AAC/MP4 support and disables export when it is unavailable. This is client-side encoding, not server-side FFmpeg rendering; large videos may depend on browser memory and hardware.
- Procedural SVG art is not AI image generation and does not source archival photographs. It uses visual clues in scene text and style palette to build several parallax layers, then animates camera movement and atmosphere on Canvas.

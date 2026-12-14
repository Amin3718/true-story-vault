# Optional Microsoft Azure neural narration

The studio now has a server-side integration with Microsoft's official `microsoft-cognitiveservices-speech-sdk` npm package. The SDK is MIT-licensed; that software license does not make the hosted Azure Speech synthesis service free or grant rights to every generated voice/audio use.

## Credentials and cost

Real synthesis and live voice-list verification require an Azure Speech resource and the server-only environment values `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`, plus the explicit opt-in `AZURE_SPEECH_ENABLED=true`. The sample config keeps this opt-in false. Unless all three are set, `/api/speech/status` reports disabled, no provider request is made, and no placeholder audio is returned. The UI never sends the key to the browser.

Copy `.env.example` to `.env` for local development and fill it only with your own resource values; `.env` is ignored by Git. In hosted deployments, configure both values as server secrets. Confirm the current Azure Speech pricing, free-tier eligibility/limits, billing settings, regional voice availability, and Microsoft's applicable speech/voice terms in your own Azure account before enabling this provider. This repository does not guarantee that Azure use is free, that a free quota applies, or that commercial rights are granted.

## Voice resolution

The app requests `en-US-AndrewNeural` by default. The server asks the configured Speech resource for its actual `en-US` voice list. It only selects `en-US-AndrewMultilingualNeural` as a default fallback when that exact short name is returned by that live service query. If neither name is returned, generation is rejected; the server never substitutes a browser voice or another provider. Voice selection is episode-specific.

## Audio and captions

Generation reads the episode's saved English script, uses Azure Speech SDK synthesis in RIFF 24 kHz 16-bit mono PCM, captures SDK word-boundary events and their 100-nanosecond audio offsets/durations, and groups adjacent words into short phrase cues. The WAV is stored in the current browser's IndexedDB and is downloadable. Captions and scene lengths use the synthesis response timing. Re-generating after a script change replaces the selected narration and cues. A stale neural track is excluded from mixes and blocks MP4 rendering until refreshed. Speech Synthesis in the browser remains a visibly separate preview-only fallback and is never represented as generated Andrew audio.

For MP4 export, the existing browser WebCodecs exporter receives the generated WAV mix and draws captions on the corresponding frame timeline. Codec support is still browser-dependent. Audio blobs are local to the browser and must be generated or uploaded again on another device.

## Verification boundary

Unit tests use a fake SDK/service response to verify voice-name selection, no silent substitution, word-boundary-to-subtitle timing, and no-credentials behavior. They do not prove that a particular Azure region currently serves Andrew, exercise a real account, establish current prices/usage rights, or produce a real Microsoft WAV. Those require configured credentials and a live provider call.

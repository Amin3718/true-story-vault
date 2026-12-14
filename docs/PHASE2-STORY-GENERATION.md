# Phase 2 story generation

Story generation is optional and stays disabled until the **Node API server** has provider configuration. The browser does not receive the API key.

1. Copy `.env.example` to `.env` in the repository root.
2. Set these values in `.env`:

   ```dotenv
   AI_PROVIDER=openai
   OPENAI_API_KEY=your-provider-key
   OPENAI_MODEL=your-enabled-structured-output-model
   ```

3. Optionally set `OPENAI_BASE_URL` to an HTTPS OpenAI-compatible API base URL. It defaults to `https://api.openai.com/v1`.
4. Restart the API/dev server (`npm run dev`). Confirm all required names are gone from the story studio's missing-configuration list.

Do not use `VITE_*` for secrets. `.env` is ignored by Git; `.env.example` contains placeholders only. If configuration is missing, the UI explains the missing variables and the API makes no provider request.

Generated text is returned as an unsaved proposal. Review/edit the narration and scene text, then explicitly accept it to save into the selected episode. Story-generation responses are not persisted automatically. This phase does not generate images, audio, subtitles, or video.

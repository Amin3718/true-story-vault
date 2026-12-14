import { useEffect, useState } from "react";
import { generateEpisodeStory, getStoryProviderStatus, type StoryProviderStatus } from "../lib/episodes/api";
import { episodeStoryErrors } from "../lib/episodes/storyValidation";
import { DEFAULT_VISUAL_STYLE, type EpisodeProject, type EpisodeScene, type EpisodeStoryData, type StoryGenerationProgress } from "../lib/episodes/types";

interface Props {
  episode: EpisodeProject;
  onSave: (episode: EpisodeProject) => Promise<void>;
}

function storedStory(episode: EpisodeProject): EpisodeStoryData | null {
  if (!episode.script.text || !episode.styleProfile || episode.script.targetDurationSeconds === null || episode.scenes.length === 0) return null;
  return {
    script: {
      language: "en",
      text: episode.script.text,
      targetDurationSeconds: episode.script.targetDurationSeconds,
    },
    styleProfile: episode.styleProfile,
    scenes: episode.scenes,
    timeline: { duration: 0, sceneIds: episode.timeline.sceneIds },
  };
}

const cardClass = "rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.26)] backdrop-blur-sm";
const textareaClass = "mt-1.5 block w-full resize-y rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm leading-6 text-slate-100 outline-none focus:border-amber-300/60";

export default function EpisodeStoryEditor({ episode, onSave }: Props) {
  const [proposal, setProposal] = useState<EpisodeStoryData | null>(() => storedStory(episode));
  const [providerStatus, setProviderStatus] = useState<StoryProviderStatus | null>(null);
  const [providerStatusError, setProviderStatusError] = useState("");
  const [progress, setProgress] = useState<StoryGenerationProgress | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const savedStory = storedStory(episode);

  useEffect(() => {
    setProposal(storedStory(episode));
  }, [episode.id, episode.updatedAt]);

  useEffect(() => {
    let alive = true;
    getStoryProviderStatus()
      .then((status) => {
        if (alive) setProviderStatus(status);
      })
      .catch((cause: unknown) => {
        if (alive) setProviderStatusError(cause instanceof Error ? cause.message : "Could not read AI provider configuration.");
      });
    return () => {
      alive = false;
    };
  }, []);

  const handleGenerate = async () => {
    setError("");
    setSavedMessage("");
    setProgress({ stage: "preparing", percent: 5, message: "آماده‌سازی درخواست داستان…" });
    setGenerating(true);
    try {
      const story = await generateEpisodeStory(episode.id, episode.topic, episode.visualStylePreference || DEFAULT_VISUAL_STYLE, setProgress);
      setProposal(story);
    } catch (cause) {
      setProgress(null);
      setError(cause instanceof Error ? cause.message : "تولید داستان انجام نشد.");
    } finally {
      setGenerating(false);
    }
  };

  const updateScript = (text: string) => {
    setSavedMessage("");
    setProposal((current) => current ? { ...current, script: { ...current.script, text } } : current);
  };

  const updateScene = (index: number, field: "narrationText" | "visualDescription" | "imagePrompt", value: string) => {
    setSavedMessage("");
    setProposal((current) => current ? {
      ...current,
      scenes: current.scenes.map((scene, sceneIndex): EpisodeScene => sceneIndex === index ? { ...scene, [field]: value } : scene),
    } : current);
  };

  const acceptStory = async () => {
    if (!proposal) return;
    const issues = episodeStoryErrors(proposal);
    if (issues.length) {
      setError(issues.slice(0, 5).join(" "));
      return;
    }
    setSaving(true);
    setError("");
    setSavedMessage("");
    try {
      await onSave({
        ...episode,
        ...proposal,
        timeline: { duration: 0, sceneIds: proposal.scenes.map((scene) => scene.id) },
      });
      setSavedMessage("داستان و صحنه‌ها برای همین اپیزود ذخیره شدند.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ذخیره داستان انجام نشد.");
    } finally {
      setSaving(false);
    }
  };

  const discardProposal = () => {
    setProposal(savedStory);
    setError("");
    setSavedMessage("");
    setProgress(null);
  };

  const missingConfiguration = providerStatus?.missing ?? [];
  const canGenerate = Boolean(providerStatus?.configured && episode.topic.trim().length >= 3 && !generating);
  const proposalErrors = proposal ? episodeStoryErrors(proposal) : [];

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-black tracking-tight text-amber-200">تولید داستان و صحنه‌ها با هوش مصنوعی</h2>
          <p className="mt-1.5 max-w-3xl text-xs leading-6 text-slate-400">
            فقط فیلمنامه انگلیسی، تقسیم‌بندی صحنه‌ها و مشخصات بصری تولید می‌شوند. هنوز تصویر، صدا، زیرنویس یا ویدیو ساخته نمی‌شود.
          </p>
        </div>
        {episode.script.text && <span className="rounded-full border border-emerald-300/25 bg-emerald-300/10 px-3 py-1 text-[11px] font-bold text-emerald-200">داستان ذخیره‌شده</span>}
      </div>

      <div className="mt-4 rounded-2xl border border-white/8 bg-black/20 p-3.5">
        {providerStatusError ? (
          <p role="status" className="text-xs leading-6 text-rose-200">وضعیت اتصال هوش مصنوعی خوانده نشد: {providerStatusError}</p>
        ) : !providerStatus ? (
          <p role="status" className="text-xs text-slate-300">در حال بررسی تنظیمات سرویس هوش مصنوعی…</p>
        ) : providerStatus.configured ? (
          <p role="status" className="text-xs leading-6 text-emerald-200">
            اتصال سروری آماده است · {providerStatus.provider}{providerStatus.model ? ` · مدل ${providerStatus.model}` : ""}. کلید فقط روی سرور استفاده می‌شود.
          </p>
        ) : !providerStatus.supported ? (
          <p role="status" className="text-xs leading-6 text-amber-100">ارائه‌دهندهٔ «{providerStatus.provider}» پشتیبانی نمی‌شود. مقدار <code dir="ltr">AI_PROVIDER=openai</code> را در تنظیمات سرور قرار دهید.</p>
        ) : (
          <div role="status" className="text-xs leading-6 text-amber-100">
            <p>تولید فعلاً غیرفعال است؛ هیچ درخواست یا کلیدی به مرورگر ارسال نمی‌شود.</p>
            <p className="mt-1">تنظیمات موردنیاز در سرور: {missingConfiguration.map((key) => <code key={key} dir="ltr" className="mx-1 rounded bg-black/30 px-1.5 py-0.5">{key}</code>)}</p>
            <p className="mt-1 text-slate-400">در صورت استفاده از فایل <code dir="ltr">.env</code>، پس از تکمیل تنظیمات سرور را دوباره اجرا کنید.</p>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={!canGenerate}
          className="rounded-xl bg-gradient-to-l from-amber-300 via-amber-400 to-orange-500 px-4 py-2.5 text-xs font-black text-slate-950 shadow-lg shadow-amber-500/15 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {generating ? "در حال تولید…" : "تولید داستان"}
        </button>
        <span className="text-[11px] text-slate-400">موضوع: {episode.topic.trim() ? episode.topic : "ابتدا موضوع را در کادر اطلاعات پیش‌نویس وارد کنید."}</span>
      </div>

      {progress && (
        <div className="mt-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3" role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs text-amber-100">
            <span>{progress.message}</span>
            <span className="shrink-0 font-mono">{progress.percent}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500 transition-[width] duration-300" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-300/20 bg-rose-500/10 px-3 py-2.5 text-xs leading-6 text-rose-100">{error}</p>}
      {savedMessage && <p role="status" className="mt-3 rounded-xl border border-emerald-300/20 bg-emerald-500/[0.08] px-3 py-2.5 text-xs text-emerald-100">{savedMessage}</p>}

      {proposal && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-white">بازبینی پیش‌نویس داستان</h3>
              <p className="mt-1 text-[11px] text-slate-400">{proposal.scenes.length} صحنه · {proposal.script.text.trim().split(/\s+/).filter(Boolean).length} واژه · هدف {proposal.script.targetDurationSeconds} ثانیه</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={discardProposal} disabled={saving || generating} className="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-bold text-slate-300 hover:bg-white/5 disabled:opacity-40">بازگشت به نسخه ذخیره‌شده</button>
              <button type="button" onClick={() => void acceptStory()} disabled={saving || generating || proposalErrors.length > 0} className="rounded-lg bg-emerald-400/15 px-3 py-2 text-[11px] font-black text-emerald-200 ring-1 ring-emerald-300/25 hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-40">{saving ? "در حال ذخیره…" : "پذیرش و ذخیره در این اپیزود"}</button>
            </div>
          </div>

          {proposalErrors.length > 0 && <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs leading-6 text-rose-100">برای ذخیره، این موارد را اصلاح کنید: {proposalErrors.slice(0, 5).join(" ")}</p>}

          <label className="block rounded-2xl border border-white/8 bg-black/20 p-3.5 text-xs font-bold text-slate-300">
            English documentary narration script
            <textarea rows={8} value={proposal.script.text} onChange={(event) => updateScript(event.currentTarget.value)} className={textareaClass} />
          </label>

          <div className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.045] p-3.5">
            <h4 className="text-xs font-black text-amber-200">پروفایل بصری مشترک</h4>
            <p className="mt-2 text-sm font-bold text-white">{proposal.styleProfile.name}</p>
            <p className="mt-1 text-xs leading-6 text-slate-300">{proposal.styleProfile.visualStyle}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {proposal.styleProfile.palette.map((color, index) => <span key={`${color}-${index}`} className="h-5 w-5 rounded-full ring-1 ring-white/25" title={color} style={{ backgroundColor: color }} />)}
              <span className="text-[11px] text-slate-300">نور: {proposal.styleProfile.lighting}</span>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-slate-400">حرکت دوربین: {proposal.styleProfile.cameraLanguage}</p>
            <ul className="mt-2 list-disc space-y-1 pr-5 text-[11px] leading-5 text-slate-400">{proposal.styleProfile.consistencyRules.map((rule, index) => <li key={`${index}-${rule}`}>{rule}</li>)}</ul>
          </div>

          <div className="grid gap-3 xl:grid-cols-2">
            {proposal.scenes.map((scene, index) => (
              <article key={scene.id} className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-black text-amber-200">صحنه {String(scene.order).padStart(2, "0")} · {scene.metadata.shotType}</h4>
                    <p className="mt-1 text-[11px] text-slate-400">{scene.metadata.setting} · {scene.metadata.timePeriod} · {scene.metadata.mood}</p>
                  </div>
                  <span className="rounded-full bg-white/[0.06] px-2 py-1 text-[10px] text-slate-400">{scene.transition}</span>
                </div>
                <label className="block text-[11px] font-bold text-slate-300">
                  Scene narration
                  <textarea rows={2} value={scene.narrationText} onChange={(event) => updateScene(index, "narrationText", event.currentTarget.value)} className={textareaClass} />
                </label>
                <label className="block text-[11px] font-bold text-slate-300">
                  توضیح بصری صحنه
                  <textarea rows={3} value={scene.visualDescription} onChange={(event) => updateScene(index, "visualDescription", event.currentTarget.value)} className={textareaClass} />
                </label>
                <label className="block text-[11px] font-bold text-slate-300">
                  Image-generation prompt (برای مرحله تولید تصویر)
                  <textarea rows={3} value={scene.imagePrompt} onChange={(event) => updateScene(index, "imagePrompt", event.currentTarget.value)} className={textareaClass} />
                </label>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

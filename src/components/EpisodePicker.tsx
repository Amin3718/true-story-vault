import { useRef, useState, type FormEvent } from "react";
import { DEFAULT_VISUAL_STYLE, DOSS_REFERENCE_EPISODE, VISUAL_STYLE_SUGGESTIONS, type EpisodeSummary } from "../lib/episodes/types";

interface Props {
  episodes: EpisodeSummary[];
  activeId: string;
  loading: boolean;
  storageError: string;
  onSelect: (id: string) => void;
  onCreate: (input: { title: string; topic: string; visualStylePreference: string }) => Promise<void>;
  onImport: (project: unknown) => Promise<void>;
  onExport: (id: string) => Promise<void>;
}

export default function EpisodePicker({
  episodes,
  activeId,
  loading,
  storageError,
  onSelect,
  onCreate,
  onImport,
  onExport,
}: Props) {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [visualStylePreference, setVisualStylePreference] = useState(DEFAULT_VISUAL_STYLE);
  const [customVisualStyle, setCustomVisualStyle] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const isReference = activeId === DOSS_REFERENCE_EPISODE.id;

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const chosenStyle = visualStylePreference === "custom" ? customVisualStyle.trim() : visualStylePreference;
      if (chosenStyle.length < 3 || chosenStyle.length > 240) throw new Error("توصیف استایل باید بین ۳ تا ۲۴۰ نویسه باشد.");
      await onCreate({ title: title.trim() || "Untitled documentary episode", topic: topic.trim(), visualStylePreference: chosenStyle });
      setTitle("");
      setTopic("");
      setVisualStylePreference(DEFAULT_VISUAL_STYLE);
      setCustomVisualStyle("");
      setShowCreate(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the episode.");
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (event: FormEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      const project: unknown = JSON.parse(await file.text());
      await onImport(project);
      setMessage("Draft project imported. It has its own ID and file.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not import the episode project.");
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setMessage("");
    try {
      await onExport(activeId);
      setMessage("Draft project backup downloaded.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not export the episode project.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-5 rounded-2xl border border-white/10 bg-white/[0.035] p-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.22)] backdrop-blur-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="min-w-0 flex-1 text-xs font-bold text-slate-300">
          پروژه فعال
          <select
            value={activeId}
            disabled={loading || busy}
            onChange={(event) => onSelect(event.currentTarget.value)}
            className="mt-1.5 block w-full rounded-xl border border-white/10 bg-[#0c1220] px-3 py-2.5 text-sm font-semibold text-white outline-none transition focus:border-amber-300/60 disabled:opacity-50"
          >
            <option value={DOSS_REFERENCE_EPISODE.id}>{DOSS_REFERENCE_EPISODE.title} — نسخه مرجع</option>
            {episodes.map((episode) => (
              <option key={episode.id} value={episode.id}>
                {episode.title} — پیش‌نویس
              </option>
            ))}
          </select>
        </label>
        <div className="flex shrink-0 flex-wrap gap-2 pt-5 sm:pt-0">
          <button
            type="button"
            onClick={() => {
              setMessage("");
              setShowCreate(true);
            }}
            disabled={busy}
            className="rounded-xl bg-gradient-to-l from-amber-300 via-amber-400 to-orange-500 px-3.5 py-2.5 text-xs font-black text-slate-950 shadow-lg shadow-amber-500/15 transition hover:brightness-110 disabled:opacity-50"
          >
            + اپیزود جدید
          </button>
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={busy || isReference}
            title={isReference ? "اپیزود مرجع همراه فایل‌های اصلی در مخزن نگهداری می‌شود." : "دانلود نسخه پشتیبان JSON"}
            className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            پشتیبان JSON
          </button>
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            disabled={busy}
            className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
          >
            واردکردن پیش‌نویس
          </button>
          <input ref={importRef} type="file" accept="application/json,.json" onChange={handleImport} className="hidden" />
        </div>
      </div>
      {(storageError || message) && (
        <p role="status" className="mt-2 rounded-xl bg-white/[0.045] px-3 py-2 text-xs leading-5 text-amber-100">
          {storageError || message}
        </p>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation">
          <form
            onSubmit={submitCreate}
            role="dialog"
            aria-modal="true"
            aria-labelledby="episode-create-title"
            className="w-full max-w-lg space-y-4 rounded-3xl border border-white/10 bg-[#101827] p-5 shadow-2xl"
          >
            <div>
              <p className="text-xs font-bold text-amber-200">پروژه جدید · آمادهٔ استودیوی داستان</p>
              <h2 id="episode-create-title" className="mt-1 text-xl font-black text-white">ساخت اپیزود مستند</h2>
              <p className="mt-2 text-xs leading-6 text-slate-400">این پروژه جدا ذخیره می‌شود. موضوع و استایل بصری را انتخاب کنید؛ سپس فیلمنامه و صحنه‌های مستند انگلیسی برای بازبینی تولید می‌شوند. تصویر و صدا هنوز تولید نمی‌شوند.</p>
            </div>
            <label className="block text-xs font-bold text-slate-300">
              نام پروژه
              <input
                autoFocus
                maxLength={120}
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
                placeholder="مثلاً: سفر به قطب جنوب"
                className="mt-1.5 block w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-amber-300/60"
              />
            </label>
            <label className="block text-xs font-bold text-slate-300">
              موضوع (اختیاری)
              <input
                maxLength={500}
                value={topic}
                onChange={(event) => setTopic(event.currentTarget.value)}
                placeholder="مثلاً: سفر به قطب جنوب"
                className="mt-1.5 block w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-amber-300/60"
              />
            </label>
            <label className="block text-xs font-bold text-slate-300">
              استایل بصری سراسری
              <select
                value={visualStylePreference}
                onChange={(event) => setVisualStylePreference(event.currentTarget.value)}
                className="mt-1.5 block w-full rounded-xl border border-white/10 bg-[#0b1220] px-3 py-2.5 text-sm text-white outline-none focus:border-amber-300/60"
              >
                {VISUAL_STYLE_SUGGESTIONS.map((style) => <option key={style} value={style}>{style}</option>)}
                {visualStylePreference !== "custom" && !VISUAL_STYLE_SUGGESTIONS.includes(visualStylePreference as typeof VISUAL_STYLE_SUGGESTIONS[number]) && <option value={visualStylePreference}>{visualStylePreference}</option>}
                <option value="custom">استایل سفارشی…</option>
              </select>
            </label>
            {visualStylePreference === "custom" && (
              <input
                maxLength={240}
                required
                aria-label="توصیف استایل بصری سفارشی"
                value={customVisualStyle}
                onChange={(event) => setCustomVisualStyle(event.currentTarget.value)}
                placeholder="توصیف استایل بصری دلخواه (۳ تا ۲۴۰ نویسه)"
                className="block w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-amber-300/60"
              />
            )}
            {message && <p role="alert" className="text-xs text-rose-200">{message}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} disabled={busy} className="rounded-xl border border-white/10 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-white/5 disabled:opacity-50">
                ביטול
              </button>
              <button type="submit" disabled={busy} className="rounded-xl bg-amber-300 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-200 disabled:opacity-50">
                {busy ? "שומר…" : "צור ושמור טיוטה"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

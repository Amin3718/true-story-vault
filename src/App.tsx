import { useMemo, useState, type ReactNode } from "react";
import ShortPlayer from "./components/ShortPlayer";
import { buildStory } from "./lib/story";
import type { Timeline } from "./lib/types";

// All assets are bundled directly into the single HTML build.
import timelineJson from "./assets/timeline.json";
import narrationUrl from "./assets/narration.mp3";
import captionsRaw from "./assets/captions.srt?raw";

const TIMELINE = timelineJson as Timeline;

const TITLES = [
  "He Saved 75 Soldiers on Hacksaw Ridge… Without a Weapon",
  "0 Bullets Fired. 75 Lives Saved. The Real Hacksaw Ridge",
  "The Unarmed Medic Who Refused to Leave (Desmond Doss)",
];

const DESCRIPTION = [
  "In May 1945, during the Battle of Okinawa, unarmed U.S. Army combat medic Desmond T. Doss scaled the 400-foot sheer cliff known as Hacksaw Ridge.",
  "",
  "When a ferocious counterattack drove his battalion back down the escarpment, Doss refused to retreat. Alone in the smoke for 12 straight hours, whispering 'Lord, please help me get one more,' he lowered roughly 75 wounded soldiers down the cliff one by one using a double bowline knot. Weeks later, wounded by 17 pieces of grenade shrapnel, he still gave up his stretcher for another soldier. On October 12, 1945, President Harry S. Truman awarded him the Medal of Honor — the first conscientious objector in history to receive it.",
  "",
  "Follow for more true stories.",
  "",
  "#shorts #truestory #hacksawridge #desmonddoss #ww2 #history #hero #documentary",
].join("\n");

const UPLOAD_STEPS = [
  "روی دکمه طلایی «دانلود ویدیو MP4» بزنید؛ موتور رندر مستقیم، ویدیو را فریم‌به‌فریم با کیفیت اصلی Full HD (1080×1920 • 30fps) بدون افت فریم می‌سازد و فایل MP4 آماده را خودکار دانلود می‌کند.",
  "در YouTube Studio روی Create → Upload videos کلیک کنید و فایل MP4 دانلودشده را انتخاب کنید.",
  "یکی از عنوان‌ها و توضیحات زیر را با یک کلیک کپی کنید و در صورت تمایل فایل زیرنویس SRT را هم در بخش Subtitles اضافه کنید.",
];

const ARC_STEPS = [
  "شروع",
  "پیمان",
  "صعود",
  "عقب‌نشینی",
  "دعا",
  "طناب نجات",
  "۷۵ نجات",
  "فداکاری",
  "مدال افتخار",
  "جاودانه",
];

function Card({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section
      className={`rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.3)] backdrop-blur-sm ${className}`}
    >
      <h2 className="mb-3.5 text-base font-black tracking-tight text-amber-200">{title}</h2>
      {children}
    </section>
  );
}

function CopyButton({
  value,
  id,
  copiedId,
  onCopy,
}: {
  value: string;
  id: string;
  copiedId: string;
  onCopy: (id: string, val: string) => void;
}) {
  const isCopied = copiedId === id;
  return (
    <button
      type="button"
      onClick={() => onCopy(id, value)}
      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
        isCopied
          ? "bg-emerald-400/20 text-emerald-300 ring-1 ring-emerald-400/40"
          : "bg-white/10 text-slate-200 hover:bg-white/20"
      }`}
    >
      {isCopied ? "کپی شد ✓" : "کپی"}
    </button>
  );
}

export default function App() {
  const story = useMemo(() => buildStory(TIMELINE), []);
  const [copiedId, setCopiedId] = useState("");

  const captionsUrl = useMemo(
    () => URL.createObjectURL(new Blob([captionsRaw], { type: "text/plain;charset=utf-8" })),
    [],
  );

  const fullStoryText = useMemo(() => TIMELINE.sentences.map((s) => s.text).join(" "), []);

  const handleCopy = (id: string, value: string) => {
    navigator.clipboard?.writeText(value).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? "" : cur)), 1800);
    });
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[radial-gradient(ellipse_at_top,#1e2a3a_0%,#0b101d_48%,#04060c_100%)] px-4 py-8 text-slate-100 md:px-8 md:py-10"
    >
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header */}
        <header className="space-y-3 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-300/25 bg-amber-300/10 px-4 py-1 text-xs font-bold text-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
            <span>انیمیشن سینمایی + ۶ عکس و سند واقعی</span>
            <span className="text-amber-300/50">•</span>
            <span dir="ltr">9:16 Full HD MP4</span>
            <span className="text-amber-300/50">•</span>
            <span>۵۹ ثانیه</span>
          </div>
          <h1 className="text-3xl font-black tracking-tight text-white md:text-5xl">
            قهرمان بدون سلاحِ هک‌سا ریج
          </h1>
          <p className="mx-auto max-w-2xl text-sm leading-7 text-slate-300 md:text-base">
            فیلم کوتاه انیمیشنی یکپارچه از ماجرای واقعی{" "}
            <span dir="ltr" className="inline-block font-semibold text-white">
              Desmond T. Doss
            </span>{" "}
            در ارتفاعات <span dir="ltr" className="inline-block font-semibold text-white">Hacksaw Ridge</span> — ترکیب
            ۱۰ نمای سه‌بعدی سینمایی و موشن‌گرافیک‌های زنده با ۶ عکس و سند واقعی ارتش آمریکا و کاخ سفید، روایت و زیرنویس
            انگلیسی و <strong className="text-amber-200">خروجی مستقیم و بدون افت فریم MP4</strong>.
          </p>
        </header>

        {/* Main Studio */}
        <div className="grid items-start gap-8 lg:grid-cols-[auto_1fr]">
          <div className="lg:sticky lg:top-6">
            <ShortPlayer story={story} audioSrc={narrationUrl} fileBase="desmond-doss-hacksaw-ridge-short" />
          </div>

          <div className="grid gap-5">
            {/* Single continuous story arc bar */}
            <Card title="یک داستان واقعی، از ابتدا تا پایان">
              <p className="mb-4 text-sm leading-7 text-slate-300">
                کل این ویدیو روایت <strong className="text-white">یک ماجرای واقعی و حیرت‌انگیز</strong> است: «دزموند
                داس»، امدادگر ۲۶ ساله‌ای که قسم خورده بود هرگز به سلاح دست نزند، در مه ۱۹۴۵ بالای صخره‌ی ۴۰۰ فوتی{" "}
                <span dir="ltr" className="inline-block font-semibold text-white">
                  Hacksaw Ridge
                </span>{" "}
                در اوکیناوا یک‌تنه در دل آتش ماند و در ۱۲ ساعت با گره طناب و زمزمه‌ی{" "}
                <span dir="ltr" className="inline-block text-amber-200">
                  “Lord, help me get one more”
                </span>{" "}
                حدود <strong className="text-white">۷۵ سرباز مجروح</strong> را یکی‌یکی از صخره پایین فرستاد و نخستین
                مخالف جنگِ مسلحانه‌ای شد که مدال افتخار کنگره را از دست رئیس‌جمهور ترومن دریافت کرد.
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {ARC_STEPS.map((step, i) => (
                  <div key={step} className="flex items-center gap-1.5">
                    <span className="rounded-full border border-white/12 bg-white/[0.06] px-3 py-1 font-bold text-slate-100">
                      {step}
                    </span>
                    {i < ARC_STEPS.length - 1 && <span className="text-amber-300/60">←</span>}
                  </div>
                ))}
              </div>
            </Card>

            {/* Titles & Description */}
            <div className="grid gap-5 md:grid-cols-2">
              <Card title="عنوان‌های پیشنهادی یوتیوب">
                <ul className="space-y-2.5">
                  {TITLES.map((t, i) => (
                    <li
                      key={t}
                      className="flex items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2.5 ring-1 ring-white/5"
                    >
                      <span dir="ltr" className="text-left text-xs font-medium leading-5 text-slate-100">
                        {t}
                      </span>
                      <CopyButton id={`title-${i}`} value={t} copiedId={copiedId} onCopy={handleCopy} />
                    </li>
                  ))}
                </ul>
              </Card>

              <Card title="توضیحات و هشتگ‌ها">
                <div className="space-y-2.5">
                  <pre
                    dir="ltr"
                    className="whitespace-pre-wrap rounded-xl bg-black/30 p-3 text-left font-sans text-xs leading-5 text-slate-200 ring-1 ring-white/5"
                  >
                    {DESCRIPTION}
                  </pre>
                  <div className="flex justify-end">
                    <CopyButton id="desc" value={DESCRIPTION} copiedId={copiedId} onCopy={handleCopy} />
                  </div>
                </div>
              </Card>
            </div>

            {/* Extra downloads + Upload steps */}
            <div className="grid gap-5 md:grid-cols-2">
              <Card title="خروجی آسان MP4 و آپلود">
                <ol className="list-decimal space-y-2.5 pr-5 text-sm leading-7 text-slate-200">
                  {UPLOAD_STEPS.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </Card>

              <Card title="فایل‌های جانبی (اختیاری)">
                <div className="flex flex-col gap-2.5">
                  <a
                    href={narrationUrl}
                    download="desmond-doss-narration.mp3"
                    className="flex items-center justify-between rounded-2xl bg-white/8 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/15"
                  >
                    <span>فایل صدای روایت</span>
                    <span dir="ltr" className="font-mono text-xs text-amber-200/80">
                      MP3
                    </span>
                  </a>
                  <a
                    href={captionsUrl}
                    download="desmond-doss-captions.srt"
                    className="flex items-center justify-between rounded-2xl bg-white/8 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/15"
                  >
                    <span>فایل زیرنویس انگلیسی</span>
                    <span dir="ltr" className="font-mono text-xs text-amber-200/80">
                      SRT
                    </span>
                  </a>
                </div>
                <p className="mt-3 text-xs leading-6 text-slate-400">
                  خروجی اصلی ویدیو (دکمه طلایی «دانلود ویدیو MP4») صدا، موسیقی، افکت‌ها و زیرنویس را یکجا داخل فایل MP4
                  تحویل می‌دهد.
                </p>
              </Card>
            </div>

            {/* Full continuous English narration script */}
            <Card title="متن کامل داستان (English Narration)">
              <p
                dir="ltr"
                className="rounded-2xl bg-black/30 p-4 text-left text-sm leading-7 text-slate-200 ring-1 ring-white/5"
              >
                {fullStoryText}
              </p>
              <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400">
                <span>گوینده: صدای نورال انگلیسی (Andrew)</span>
                <CopyButton id="script" value={fullStoryText} copiedId={copiedId} onCopy={handleCopy} />
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

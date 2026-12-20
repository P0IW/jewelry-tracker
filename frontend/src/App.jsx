import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo, Fragment } from "react";
import ReactDOM from "react-dom";
import axios from "axios";
import "./App.css";

// The deployed Render backend. Can be overridden at build time with
// VITE_API_URL (used by the local sandbox preview: VITE_API_URL=/api).
const API_URL =
  import.meta.env.VITE_API_URL ||
  "https://jewelry-tracker-dq0w.onrender.com/api";

// ─── العاصمة clients ──────────────────────────────────────────────────────────
const CAPITAL_CLIENTS = [
  "فتوح", "بن علي فوت لوفر", "بن علي", "سعيد",
  "سعيد كتلونيا", "خميس مليانة", "الحاج حسين",
];
const isCapitalClient = (name) =>
  CAPITAL_CLIENTS.some((c) => name?.trim() === c);

// ─── GMT date helpers — the whole site runs on Greenwich Mean Time ───────────
// Day boundaries, today's file, the header date and exports all follow
// GMT/UTC — NOT the device's timezone — so every user, on any device in
// any country, sees the exact same "today". Day changes at 00:00 GMT.
const GMT_TIMEZONE = "Etc/GMT"; // UTC / Greenwich Mean Time
const gmtDateISO = (date = new Date()) =>
  date.toLocaleDateString("sv-SE", { timeZone: GMT_TIMEZONE }); // → YYYY-MM-DD

// ─── Date helper (ISO → DD/MM/YYYY) ───────────────────────────────────────────
function fmtArchiveDate(iso) {
  if (!iso) return "—";
  const parts = String(iso).split("-");
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

// ─── Axios instance ────────────────────────────────────────────────────────────
const api = axios.create({ baseURL: API_URL });

// ─── Login token storage ("ابقني متصلاً" → localStorage, else sessionStorage) ──
const TOKEN_KEY = "jt_token";
let onAuthExpired = null; // set by App — forces the login screen on 401

function saveToken(token, remember) {
  clearToken();
  try {
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  } catch {
    /* ignore */
  }
}
function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function clearToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}
/** Read the token payload (without verifying — just to survive a backend
 *  hiccup while restoring a saved login; a bad token still gets 401 → re-login). */
function tokenPayload() {
  try {
    const t = readToken();
    if (!t) return null;
    const b64 = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(atob(b64));
    return p?.username ? { id: p.id, username: p.username, isAdmin: !!p.isAdmin } : null;
  } catch {
    return null;
  }
}

// Attach the token to every request; a 401 → back to the login page
api.interceptors.request.use((cfg) => {
  const t = readToken();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});
api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err?.response?.status === 401 && err.config?.url !== "/auth/login") {
      clearToken();
      onAuthExpired?.();
    }
    return Promise.reject(err);
  },
);

// ─── Login background: hand-drawn topographic contours ────────────────────────
/** Generates `count` nested contour paths around (cx, cy) — like the
 *  elevation lines of a hill on a topo map. Deterministic per seed. */
function topoContours(cx, cy, baseR, seed, count = 9) {
  const paths = [];
  for (let c = 0; c < count; c++) {
    const scale = 0.18 + (c / (count - 1)) * 0.82;
    const steps = 56;
    let d = "";
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      // two smooth harmonics → organic, slightly irregular contour
      const w =
        1 +
        0.15 * Math.sin(a * 3 + seed) +
        0.08 * Math.sin(a * 5 - seed * 2 + 1.7);
      const r = baseR * scale * w;
      const x = cx + r * Math.cos(a);
      const y = cy + r * 0.82 * Math.sin(a); // gently squashed = caldera look
      d += (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1) + " ";
    }
    paths.push(d + "Z");
  }
  return paths;
}

// ─── Login Page ───────────────────────────────────────────────────────────────
function LoginPage({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const hillA = useMemo(() => topoContours(300, 640, 420, 2.3), []);
  const hillB = useMemo(() => topoContours(1240, 190, 500, 4.1), []);
  const hillC = useMemo(() => topoContours(860, 830, 320, 5.8), []);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!username.trim() || !password) {
      setError("أدخل اسم المستخدم وكلمة المرور");
      return;
    }
    setBusy(true);
    try {
      const res = await api.post("/auth/login", {
        username: username.trim(),
        password,
        remember,
      });
      if (res.data?.success && res.data.token) {
        saveToken(res.data.token, remember);
        onLogin(res.data.user);
      } else {
        setError("تعذر تسجيل الدخول");
      }
    } catch (err) {
      setError(err.response?.data?.message || "تعذر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      {/* drifting topographic contours */}
      <div className="login-topo" aria-hidden="true">
        <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
          <g className="topo-group topo-group-a">
            {hillA.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
          <g className="topo-group topo-group-b">
            {hillB.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
          <g className="topo-group topo-group-c">
            {hillC.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
        </svg>
      </div>
      {/* soft blurred gold glows */}
      <div className="login-glow login-glow-1" aria-hidden="true" />
      <div className="login-glow login-glow-2" aria-hidden="true" />

      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <span className="login-logo">
            <img src="/logo.png" alt="شعار تتبع الطلبات" />
          </span>
          <h1>تتبع الطلبات</h1>
          <p>سجّل الدخول للمتابعة</p>
        </div>

        {error && <div className="login-error">{error}</div>}

        <label className="login-field">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="اسم المستخدم"
            autoComplete="username"
            autoFocus
            dir="ltr"
            style={{ textAlign: "right" }}
          />
        </label>

        <label className="login-field">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <input
            type={showPw ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور"
            autoComplete="current-password"
            dir="ltr"
            style={{ textAlign: "right" }}
          />
          <button
            type="button"
            className="login-eye"
            onClick={() => setShowPw((v) => !v)}
            title={showPw ? "إخفاء" : "إظهار"}
            tabIndex={-1}
          >
            {showPw ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </label>

        <label className="login-remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>ابقني متصلاً</span>
        </label>

        <button type="submit" className="login-btn" disabled={busy}>
          {busy ? <span className="login-spinner" /> : "تسجيل الدخول"}
        </button>
      </form>

      <div className="login-footer">لوحة تحكم ورشة الطلبيات</div>
    </div>
  );
}

// ─── Inside-app background — glossy "liquid light", still as glass ───────────
// The 2026 / Apple-style finish: no contour lines and no motion at all.
// Three pools of golden light, heavily soft-focused and theme-aware, melt
// into one smooth glossy wash, completed by a still glass sheen at the top.
// It fades in once when the app loads, then never moves again — a clean,
// professional surface that stays out of the way.
function AppGlow() {
  return (
    <div className="app-glow" aria-hidden="true">
      <div className="app-glow-pool app-glow-pool-a" />
      <div className="app-glow-pool app-glow-pool-b" />
      <div className="app-glow-pool app-glow-pool-c" />
      <div className="app-glow-sheen" />
    </div>
  );
}

// ─── Guided tour — first-time explanation of everything in the website ──────
// Opens automatically on the first login of every account (including the
// admin, once, after this update). Re-openable anytime via the "؟" button.
const TOUR_DONE_KEY = (username) =>
  `jt_tour_done_v1_${String(username || "").trim()}`;

const TOUR_STEPS = [
  {
    icon: "👋",
    title: "أهلاً بك في تتبع الطلبيات",
    body: "جولة سريعة تشرح كل شيء في الموقع: إضافة الطلبات، سطيف والعاصمة، الرسم والقص، الأرشيف، وكل الأدوات.\nأقل من دقيقة وتنتهي.",
    cta: "لنبدأ",
  },
  {
    target: ".main-form-wrap",
    title: "إضافة طلب جديد",
    body: "اكتب اسم العميل، ثم التصميم والكود والوزن، واضغط Enter أو زر ✚.\nعميل جديد ← تنشأ له بطاقة. عميل موجود ← يُضاف الطلب إلى بطاقته مباشرة.\nبعد الاسم وEnter ينتقل المؤشر تلقائياً إلى خانة التصميم.",
  },
  {
    target: ".client-card",
    fallback: ".cards-scroll",
    title: "بطاقات العملاء",
    body: "كل عميل له بطاقة تجمع طلباته ووزنه الإجمالي.\nاسحب البطاقة من المقبض ⠿ لإعادة ترتيبها، أو اضغط بالزر الأيمن على عنوانها: تعديل الاسم، حذف البطاقة، أو نقل كل طلباتها إلى اليوم.",
  },
  {
    target: ".quick-add-form",
    fallback: ".client-card",
    title: "الإضافة السريعة",
    body: "لإضافة طلب لعميل موجود دون كتابة اسمه كل مرة:\nاكتب التصميم والكود والوزن داخل بطاقته واضغط Enter — أسرع طريقة لإضافة طلبات متتابعة.",
  },
  {
    target: ".order-item",
    fallback: ".client-card",
    title: "سطر الطلب",
    body: "يعرض الكود #، التصميم، أيقونة الملف 📁 من الأرشيف إن وُجد، ثم الوزن.\nملاحظة: اكتب 750 أو 916 داخل التصميم → تظهر شارة ذهبية لامعة بجانب الاسم، واكتب فضة → شارة رمادية.\nواكتب «مع سلسلة» أو «مع سلسلة خشينة» بعد اسم التصميم → تظهر شارة سلسلة صغيرة بجانب الاسم: 🔗 زرقاء لسلسلة عادية، أو برونزية بحبات متلاصقة لسلسلة خشينة — مرّر الفأرة عليها لمعرفة نوعها.\nهذه الكلمات (مع سلسلة، خشينة، خشنة، فضة، 750…) لا تمنع مطابقة الأرشيف أبداً: «مريم مع سلسلة 469» تجد ملف «مريم469» المحفوظ، و«رحلة 750 469» تجد «رحلة469».\nالزر الأيمن على الطلب: تعديله أو حذفه أو «نقلها الى اليوم» — يبقى في يومه الأصلي مع علامة ⏩ أنه نُقل.",
  },
  {
    target: ".status-btns",
    fallback: ".client-card",
    title: "حالات الطلب",
    body: "● رسم — تم رسم التصميم\n⚖ وزن — تم حساب الوزن\n✂ قص — أُرسل للقطع\n🗄 أرشيف — محفوظ في الأرشيف\nاضغط أي زر لتنشيط حالته، واضغطه مرة أخرى للتراجع.",
  },
  {
    target: ".filter-btns",
    title: "سطيف والعاصمة",
    body: "«الكل» تعرض كل الطلبات، «سطيف» طلبات سطيف فقط، و«العاصمة» طلبات العاصمة فقط.\nبطاقات العاصمة مميزة بلون أخضر حتى تعرفها بلمحة.",
  },
  {
    target: ".search-input",
    title: "البحث الفوري",
    body: "ابحث بالاسم أو التصميم أو الكود — النتائج تظهر فوراً أثناء الكتابة.",
  },
  {
    target: ".archive-search-wrap",
    title: "البحث في الأرشيف",
    body: "اكتب اسم التصميم + الكود (مثلاً: عائشة469) ليظهر بجانب الطلب أيقونة ملف 📁 من الأرشيف.\nالحروف الكبيرة والصغيرة لا تفرق — Mayar001 و mayar001 و MAYAR001 نفس الاسم.\nكلمات السلسلة والعيار لا تفرق كذلك: اكتب «سارة مع سلسلة 469» أو «رحلة 750 469» أو «نوارة فضة 469» → كلها تجد «سارة469» و«رحلة469» و«نوارة469».\nمرّر الفأرة على الأيقونة → يظهر رقم الملف فوراً.\nنقرة عليها = نسخ الرقم، والزر الأيمن عليها = كل أرقام الملفات القديمة، جاهزة للنسخ.",
  },
  {
    target: ".archive-open-btn",
    title: "الأرشيف الكامل",
    body: "نافذة كاملة بكل ملفات الأرشيف مع البحث فيها — مرجعك الكامل لكل التصاميم السابقة.",
  },
  {
    target: ".sidebar-today",
    fallback: ".sidebar",
    title: "ملف اليوم",
    body: "لكل يوم ملف برقمه الخاص (مثل 20261207.3200).\nزر «تصدير Excel» يحفظ طلبات اليوم في ملف جاهز بضغطة واحدة.",
  },
  {
    target: ".sidebar-list",
    fallback: ".sidebar",
    title: "سجل 30 يوماً",
    body: "اضغط أي يوم سابق لعرض طلباته — للقراءة فقط حفاظاً على السجل.\nالزر الأيمن على اليوم: تصديره أو حذفه.",
  },
  {
    target: ".theme-toggle-btn",
    title: "الوضع الليلي والنهاري",
    body: "بدّل بين الوضعين كما تريح عينك — اختيارك يُحفظ تلقائياً.",
  },
  {
    target: ".user-chip",
    title: "حسابك",
    body: "اضغط على اسمك لفتح القائمة:\n👥 المستخدمون (للمدير فقط): إنشاء حسابات للفريق، كلمات المرور، والصلاحيات.\n🔑 تغيير كلمة المرور.\n🚪 تسجيل الخروج.",
  },
  {
    target: ".creator-chip",
    title: "من كتب كل طلب",
    body: "بجانب كل طلب علامة بلون كاتبها — لكل مستخدم لونه الثابت (مارو ذهبي، Mstt أزرق…) فتعرف بنظرة من أضاف الطلب.\nمرّر الفأرة عليها لرؤية الاسم كاملاً.",
  },
  {
    icon: "✨",
    title: "جاهز!",
    body: "هذا كل شيء!\nوفي صفحة الدخول: خيار «ابقني متصلاً» يبقيك داخلاً دون تسجيل كل مرة.\nإن احتجت هذا الشرح مرة أخرى في أي وقت — اضغط زر ؟ في شريط الأعلى.",
    cta: "ابدأ العمل",
  },
];

/** An element is usable as a tour target only if it is rendered and visible. */
function findVisibleTourTarget(sel) {
  if (!sel) return null;
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible =
    r.width >= 10 &&
    r.height >= 10 &&
    r.right > 0 &&
    r.bottom > 0 &&
    r.left < vw &&
    r.top < vh;
  return visible ? el : null;
}

function GuidedTour({ onClose }) {
  const [stepIndex, setStepIndex] = useState(0);
  const [closing, setClosing] = useState(false);
  const rootRef = useRef(null);
  const backdropRef = useRef(null);
  const spotRef = useRef(null);
  const cardRef = useRef(null);
  const idxRef = useRef(0);
  idxRef.current = stepIndex;

  const step = TOUR_STEPS[stepIndex];
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  // Position the spotlight + card for the current step. Runs on mount, on
  // every step change, and (throttled through rAF) on resize/scroll so the
  // highlight keeps tracking its target.
  const place = useCallback(() => {
    const backdrop = backdropRef.current;
    const spot = spotRef.current;
    const card = cardRef.current;
    if (!backdrop || !spot || !card) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const s = TOUR_STEPS[idxRef.current];
    let el = s.target ? findVisibleTourTarget(s.target) : null;
    if (!el && s.fallback) el = findVisibleTourTarget(s.fallback);

    if (el) {
      // bring targets that sit deep in the cards area into view first
      const pre = el.getBoundingClientRect();
      if (pre.top < 8 || pre.bottom > vh - 8) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      const r = el.getBoundingClientRect();
      const pad = 7;
      spot.style.opacity = "1";
      spot.style.top = `${r.top - pad}px`;
      spot.style.left = `${r.left - pad}px`;
      spot.style.width = `${r.width + pad * 2}px`;
      spot.style.height = `${r.height + pad * 2}px`;
      backdrop.style.opacity = "0";
    } else {
      spot.style.opacity = "0";
      backdrop.style.opacity = "1";
    }

    // ── card placement ──
    const cw = card.offsetWidth || 340;
    const ch = card.offsetHeight || 200;
    const M = 14; // viewport margin
    const G = 18; // gap from the spotlight

    if (!el) {
      // centered card (intro / finish steps)
      card.style.left = `${Math.round((vw - cw) / 2)}px`;
      card.style.top = `${Math.round((vh - ch) / 2)}px`;
      return;
    }
    if (vw < 640) {
      // small screens: bottom sheet
      card.style.bottom = "12px";
      card.style.top = "auto";
      card.style.left = `${Math.max(12, Math.round((vw - cw) / 2))}px`;
      return;
    }
    card.style.bottom = "auto";

    const r = el.getBoundingClientRect();
    let top = null;
    if (r.bottom + G + ch < vh - M) {
      top = r.bottom + G; // below
    } else if (r.top - G - ch > M) {
      top = r.top - G - ch; // above
    }
    if (top !== null) {
      card.style.top = `${Math.round(top)}px`;
      card.style.left = `${Math.round(
        Math.min(Math.max(M, r.left + r.width / 2 - cw / 2), vw - cw - M)
      )}px`;
      return;
    }
    // sides (RTL first-reading side: right of the target)
    if (r.right + G + cw < vw - M) {
      card.style.left = `${Math.round(r.right + G)}px`;
    } else {
      card.style.left = `${Math.max(M, Math.round(r.left - G - cw))}px`;
    }
    card.style.top = `${Math.round(
      Math.min(Math.max(M, r.top + r.height / 2 - ch / 2), vh - ch - M)
    )}px`;
  }, []);

  // First placement without transitions (avoid flying in from 0,0 on mount).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.classList.add("tour-noanim");
    place();
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => root.classList.remove("tour-noanim"))
    );
    return () => cancelAnimationFrame(raf);
  }, [place]);

  // Re-place on every step change.
  useLayoutEffect(() => {
    place();
  }, [stepIndex, place]);

  // Keep tracking on resize / any scroll (capture → also the cards area).
  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    return () => {
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      cancelAnimationFrame(raf);
    };
  }, [place]);

  const finish = useCallback(() => {
    setClosing(true);
    setTimeout(onClose, 280);
  }, [onClose]);

  const next = () => (isLast ? finish() : setStepIndex((i) => i + 1));
  const prev = () => setStepIndex((i) => Math.max(0, i - 1));

  // Keyboard: Esc = close, arrows follow RTL reading (left = next).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowLeft" && !isLast)
        setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1));
      else if (e.key === "ArrowRight" && stepIndex > 0) setStepIndex((i) => i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish, isLast, stepIndex]);

  return ReactDOM.createPortal(
    <div className={`tour-root${closing ? " tour-closing" : ""}`} dir="rtl" ref={rootRef}>
      {/* backdrop blocks clicks (no accidental tour exit — use the buttons
          or Esc) and dims the page on centered steps */}
      <div className="tour-backdrop" ref={backdropRef} />
      <div className="tour-spot" ref={spotRef} />
      <div className="tour-card" ref={cardRef}>
        <div className="tour-bar">
          <div
            className="tour-bar-fill"
            style={{ width: `${((stepIndex + 1) / TOUR_STEPS.length) * 100}%` }}
          />
        </div>
        <div className="tour-card-inner" key={stepIndex}>
          <div className="tour-head">
            <span className="tour-icon">{step.icon}</span>
            <div className="tour-title-wrap">
              <h3 className="tour-title">{step.title}</h3>
              <span className="tour-count">
                الخطوة {stepIndex + 1} من {TOUR_STEPS.length}
              </span>
            </div>
          </div>
          <p className="tour-body">{step.body}</p>
        </div>
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={finish}>
            تخطي الجولة
          </button>
          <div className="tour-nav">
            {stepIndex > 0 && (
              <button type="button" className="tour-prev" onClick={prev}>
                السابق
              </button>
            )}
            <button type="button" className="tour-next" onClick={next} autoFocus>
              {step.cta || (isLast ? "إنهاء" : "التالي")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ─── Shared helpers ──────────────────────────────────────────────────────────
/** Archive search key of an order = design + code (concatenated, trimmed). */
const orderKeyOf = (o) =>
  `${(o.design || "").trim()}${(o.code || "").trim()}`.trim();

// ─── Spec-token-blind, space-blind, case-blind archive matching ────────────
// To the archive, Mayar001 / mayar001 / MAYAR001 are the SAME name, spaces
// don't matter (مريم 469 == مريم469), Arabic-Indic digits fold away
// (٤٦٩ == 469), and the BADGE tokens inside the design are ORDER info,
// not part of the name — they must never interrupt the match:
//   • chain words  "سارة مع سلسلة 469"  is the design "سارة469"
//     (variants سلسلة/سلسة, rough خشينة/خشنة, optional leading مع)
//   • karat marks  "رحلة 750 469"       is the design "رحلة469"
//   • the metal    "نوارة فضة 469"      is the design "نوارة469"
// A karat at the END of the design glues to the code in the concatenated
// key ("رحلة750469" = رحلة + 750 + 469): the LEADING karat of a 4+ digit
// run is dropped, so it still matches. Applied to BOTH sides identically.
const CHAIN_RE = /(?<![\u0621-\u064A])(?:مع\s*)?(?:سلسلة|سلسله|سلسة|سلسه)(?:\s*(?:خشينة|خشينه|خشنة|خشنه))?(?![\u0621-\u064A])/g;
// non-global twins — a /g regex is stateful and must never be used with .test()
const CHAIN_TEST = /(?<![\u0621-\u064A])(?:مع\s*)?(?:سلسلة|سلسله|سلسة|سلسه)(?:\s*(?:خشينة|خشينه|خشنة|خشنه))?(?![\u0621-\u064A])/;
const KARAT_TOKENS = [
  "999", "916", "925", "900", "875", "833", "750", // 3-digit purities
  "24K", "22K", "21K", "18K", // letter forms
];
const KARAT_RE = new RegExp(
  `(?<![\d.,/])(?:${KARAT_TOKENS.join("|")})(?![\d.,])`,
  "gi"
);
const KARAT_TEST = new RegExp(
  `(?<![\d.,/])(?:${KARAT_TOKENS.join("|")})(?![\d.,])`,
  "i"
);
// "فضة" / "فضه" as a whole word — not glued inside a longer Arabic word
const SILVER_RE = /(?<![\u0621-\u064A])(?:فضة|فضه)(?![\u0621-\u064A])/g;
const SILVER_TEST = /(?<![\u0621-\u064A])(?:فضة|فضه)(?![\u0621-\u064A])/;
// tatweel (ـ) stretches words apart — folded away everywhere below
const TATWEEL_RE = /\u0640/g;
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const normalizeDigits = (s) =>
  String(s || "").replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
const KARAT3 = ["999", "916", "925", "900", "875", "833", "750"];
/** A digit run at the very END of the key that IS exactly a karat token is
 *  the order's CODE, not a karat mark — "سارة750" = design "سارة" + code
 *  "750" and must never collapse to "سارة" (codes like 999 / 950 / 925 are
 *  real). Karats in the middle ("رحلة 750 469") or glued to a longer code
 *  ("رحلة750469" — 750+469) are still stripped — as is a karat that
 *  FOLLOWS the code ("سارة مع سلسلة 469 750" → "سارة469"), because then
 *  other digits already sit before it. */
const TRAILING_KARAT_CODE = /(?:^|[^\d])(?:999|916|925|900|875|833|750)$/;
/** "رحلة750469" → "رحلة 469": a karat written at the end of the design
 *  glues to the code digits in the concatenated key — strip the leading
 *  karat of a 4+ digit run (a bare 3-digit code like 999 or 950 is never
 *  touched; "24K"-style letter karats get the same un-gluing). */
const unglueKarat = (s) =>
  s
    .replace(/\d{4,}/g, (run) => {
      const k = KARAT3.find((t) => run.startsWith(t));
      return k ? run.slice(k.length) : run;
    })
    .replace(/(?<!\d)(?:24K|22K|21K|18K)(?=\d)/gi, "");
/** The shared archive normalizer: strip chain words + karat marks + فضة,
 *  fold Arabic-Indic digits and tatweel, un-glue karats, drop ALL spaces and
 *  list separators, lowercase — keeping a trailing karat-shaped CODE intact. */
const normKey = (s) => {
  const t = normalizeDigits(String(s || "")).replace(TATWEEL_RE, "");
  if (TRAILING_KARAT_CODE.test(t) && !/\d/.test(t.slice(0, -3)))
    return (
      unglueKarat(
        t
          .slice(0, -3)
          .replace(CHAIN_RE, " ")
          .replace(KARAT_RE, " ")
          .replace(SILVER_RE, " ")
      )
        .replace(/[\s\-_،,]+/g, "")
        .toLowerCase() + t.slice(-3)
    );
  return unglueKarat(
    t.replace(CHAIN_RE, " ").replace(KARAT_RE, " ").replace(SILVER_RE, " ")
  )
    .replace(/[\s\-_،,]+/g, "")
    .toLowerCase();
};
const orderCiKeyOf = (o) => normKey(orderKeyOf(o));

// ─── Backend-proof archive queries ───────────────────────────────────────────
// The frontend asks the BACKEND for archive rows — and the backend version
// actually deployed may or may not know how to ignore the spec words itself.
// So every archive query is sent as a short list of candidate spellings —
// the raw key first, then progressively cleaner ones (spec words out /
// spaces out / case folded). Whatever the backend understands, one of the
// candidates is the clean stored spelling ("سارة469") and finds the rows:
// "سارة مع سلسلة 469" is searched as "سارة469" exactly as you asked.
// The candidates are only a TRANSPORT — every hit is still verified
// client-side with normKey, so a looser candidate can never create a false
// match (and the trailing-code protection keeps codes like #750 intact).
const hasSpecNoise = (s) => {
  const t = normalizeDigits(String(s || "")).replace(TATWEEL_RE, "");
  if (/\s/.test(t) || /[-_،,]/.test(t) || /[٠-٩]/.test(String(s || "")))
    return true;
  if (CHAIN_TEST.test(t) || KARAT_TEST.test(t) || SILVER_TEST.test(t))
    return true;
  // a karat glued to the code ("رحلة750469") — the un-glue changes the key
  return unglueKarat(t) !== t;
};
/** "سارة مع سلسلة469" → ["سارة مع سلسلة469", "سارة469", "سارة 469"] */
const archiveQueryCandidates = (key) => {
  const raw = String(key || "").trim();
  if (!raw) return [];
  const list = [raw];
  if (!hasSpecNoise(raw)) return list;
  // fully normalized spelling — what the stored key most likely looks like
  const compact = normKey(raw);
  if (compact && compact.length > 1 && !list.includes(compact)) list.push(compact);
  // spec words out but spaces kept — for stored keys that keep a space
  const t = normalizeDigits(raw).replace(TATWEEL_RE, "");
  const stripSpaced = (str) =>
    str
      .replace(CHAIN_RE, " ")
      .replace(KARAT_RE, " ")
      .replace(SILVER_RE, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s\-_،,]+|[\s\-_،,]+$/g, "")
      .trim();
  const spaced = (
    TRAILING_KARAT_CODE.test(t) && !/\d/.test(t.slice(0, -3))
      ? stripSpaced(t.slice(0, -3)) + t.slice(-3) // trailing code stays intact
      : stripSpaced(t)
  );
  if (spaced && spaced.length > 1 && !list.includes(spaced)) list.push(spaced);
  return list;
};

// ─── Per-user identity colors (who wrote the order) ─────────────────────────
// Every username gets its own STABLE color: the little avatar bubble and the
// name beside it are painted with it, so you can tell at a glance who wrote
// an order without reading it. Maro keeps the original gold; everyone else
// gets their own hue; unknown future users are hashed onto the remaining
// colors (they can never collide with a reserved one).
const USER_COLORS = [
  // reserved — the current team
  { grad: "linear-gradient(135deg, #d4974a, #a06d2c)", ink: "#b9732f", bd: "rgba(184,129,58,.55)" }, // Maro — gold
  { grad: "linear-gradient(135deg, #3b82f6, #1d4ed8)", ink: "#2563eb", bd: "rgba(59,111,212,.55)" },  // Mstt — blue
  { grad: "linear-gradient(135deg, #ec4899, #be185d)", ink: "#d0407a", bd: "rgba(236,72,153,.55)" },   // فاطمة — rose
  // free pool — any other username (stable hash)
  { grad: "linear-gradient(135deg, #8b5cf6, #6d28d9)", ink: "#7c3aed", bd: "rgba(139,92,246,.55)" },   // violet
  { grad: "linear-gradient(135deg, #14b8a6, #0f766e)", ink: "#0d9488", bd: "rgba(20,184,166,.55)" },  // teal
  { grad: "linear-gradient(135deg, #22c55e, #15803d)", ink: "#16a34a", bd: "rgba(34,197,94,.55)" },    // green
  { grad: "linear-gradient(135deg, #06b6d4, #0e7490)", ink: "#0891b2", bd: "rgba(6,182,212,.55)" },   // cyan
  { grad: "linear-gradient(135deg, #f97316, #c2410c)", ink: "#ea580c", bd: "rgba(249,115,22,.55)" },   // burnt orange
  { grad: "linear-gradient(135deg, #ef4444, #b91c1c)", ink: "#dc4c4c", bd: "rgba(239,68,68,.55)" },    // red
  { grad: "linear-gradient(135deg, #84cc16, #4d7c0f)", ink: "#65a30d", bd: "rgba(132,204,22,.55)" },  // olive
  { grad: "linear-gradient(135deg, #6366f1, #4338ca)", ink: "#4f46e5", bd: "rgba(99,102,241,.55)" },   // indigo
  { grad: "linear-gradient(135deg, #a3a3a3, #525252)", ink: "#78716c", bd: "rgba(161,161,161,.55)" }, // steel
];
const RESERVED_USER_COLORS = { maro: 0, mstt: 1, "فاطمة": 2 };
const userColorOf = (name) => {
  const s = String(name || "").trim().toLowerCase();
  const known = RESERVED_USER_COLORS[s];
  if (known !== undefined) return USER_COLORS[known];
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return USER_COLORS[3 + (h % (USER_COLORS.length - 3))];
};

/** A user's colored initial bubble — used next to "who wrote the order",
 *  on the account chip in the header, and in the users list. */
function UserAvatar({ name, className }) {
  const c = userColorOf(name);
  return (
    <span
      className={className}
      style={{ background: c.grad, borderColor: c.bd, color: "#fff" }}
    >
      {(String(name || "").trim().charAt(0) || "؟").toUpperCase()}
    </span>
  );
}

// ─── Karat / metal / chain badges parsed out of the design name ─────────────
// The design field often carries the karat ("حلق دوبل 750"), the metal
// ("نوارة - فضة") or a chain note ("مريم مع سلسلة 469" — the design comes
// WITH a chain: plain سلسلة, or rough سلسلة خشينة / سلسة خشنة). Those
// tokens are pulled OUT of the displayed name and shown as tiny badges
// instead, so the name stays clean and short.
// This is DISPLAY ONLY: the stored design text keeps what you typed — nothing
// is re-saved. The archive matcher IGNORES all these tokens too (normKey
// above), so they never interrupt the match.
// The badge regexes (CHAIN_RE / KARAT_RE / SILVER_RE / normalizeDigits) are
// shared with the archive normalizer — one source of truth, above.

/** design → { name, karats[], silver, chain } — name = design minus the
 *  tokens. chain = null | "plain" | "rough" (سلسلة / سلسلة خشينة).
 *  If the whole design is ONLY tokens ("سلسلة", "مع سلسلة خشينة"), the raw
 *  text comes back as the name — a row is never left nameless. */
const parseDesignSpecs = (design) => {
  const raw = String(design || "");
  if (!raw.trim()) return { name: raw, karats: [], silver: false, chain: null };
  // normalize Arabic-Indic digits (٧٥٠ → 750) and drop tatweel so badges
  // read uniformly
  const text = normalizeDigits(raw).replace(TATWEEL_RE, "");
  const karats = [];
  let silver = false;
  let chain = null;
  const cleaned = text
    .replace(CHAIN_RE, (m) => {
      // a rough chain (خشينة / خشنة / ه spellings) beats a plain one
      chain = /خشين[ةه]|خشن[ةه]/.test(m) ? "rough" : "plain";
      return " ";
    })
    .replace(KARAT_RE, (m) => {
      karats.push(m.toUpperCase());
      return " ";
    })
    .replace(SILVER_RE, () => {
      silver = true;
      return " ";
    })
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—,،.]+/, "")
    .replace(/[\s\-–—,،.]+$/, "");
  // fallback: never leave the row nameless when the design had text
  const name = cleaned.trim() || raw.trim();
  return { name, karats: [...new Set(karats)], silver, chain };
};

/** The number inside a file code is the file's true age: the HIGHER the
 *  number, the NEWER the file ("07122026.3200" → 3200, "أرشيف2024-قديم" →
 *  no number = oldest). It is the source of truth — dates can be missing or
 *  unreliable in the imported archive, but the number never lies. */
const fileSeqOf = (file) => {
  const s = String(file || "").trim();
  const tail = s.includes(".")
    ? s.slice(s.lastIndexOf(".") + 1)
    : s;
  return /^\d+$/.test(tail) ? Number(tail) : null;
};

/** Sort archive rows LATEST-first. The file-code number decides — higher
 *  number = newer file = first. Date and updated_at only break ties (two
 *  files of the same day-file, or numberless imported codes). */
const cmpArchiveRows = (a, b) => {
  const an = fileSeqOf(a.storage_file);
  const bn = fileSeqOf(b.storage_file);
  if (an !== null || bn !== null) {
    if (an === null) return 1; // no number = oldest → last
    if (bn === null) return -1;
    if (an !== bn) return bn - an; // higher number = newer → first
  }
  const ad = String(a.order_date || "").trim();
  const bd = String(b.order_date || "").trim();
  if (ad !== bd) {
    if (!ad) return 1; // no date = oldest → last
    if (!bd) return -1;
    return bd.localeCompare(ad); // ISO dates → descending
  }
  return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
};
const sortArchiveRows = (rows) => [...(rows || [])].sort(cmpArchiveRows);

/** Short date DD/MM for tiny chips. */
const fmtShortDate = (iso) => {
  const parts = String(iso || "").split("-");
  if (parts.length !== 3) return iso || "";
  return `${parts[2]}/${parts[1]}`;
};

/** Clipboard copy with fallback for non-secure contexts. */
async function copyToClipboard(text) {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

// ─── Excel Export (daily orders) ──────────────────────────────────────────────
function exportToExcel(orders, sessionCode) {
  if (!orders.length) return false;
  const rows = [["اسم الطلب", "كود الملف"]];
  orders.forEach((o) => rows.push([`${o.design}${o.code}`, sessionCode]));
  const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\r\n");
  const bom = "\uFEFF";
  const blob = new Blob([bom + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sessionCode}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

// ─── Full Archive Excel Export (3 columns) ────────────────────────────────────
function exportArchiveToExcel(rows) {
  if (!rows.length) return;
  const data = [["الكود + الرقم", "رقم الملف", "التاريخ"]];
  rows.forEach((r) =>
    data.push([r.search_key, r.storage_file || "", fmtArchiveDate(r.order_date)])
  );
  const csv = data
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  const bom = "\uFEFF";
  const blob = new Blob([bom + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `الأرشيف_الكامل_${gmtDateISO()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Toast ───────────────────────────────────────────────────────────────────
function Toast({ toasts, removeToast }) {
  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          <span>{t.msg}</span>
          <button onClick={() => removeToast(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}

// ─── Confirm Modal ───────────────────────────────────────────────────────────
function ConfirmModal({ item, onConfirm, onCancel }) {
  if (!item) return null;
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <p>{item.message || `حذف طلب #${item.code} — ${item.design}؟`}</p>
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onCancel}>
            إلغاء
          </button>
          <button className="btn-delete-confirm" onClick={onConfirm}>
            حذف
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Modal ──────────────────────────────────────────────────────────────────
// Edits the ORDER itself (design / code / weight). The client (card) is never
// changed from here — that is what keeps the order on its card.
function EditModal({ item, onSave, onCancel }) {
  const [form, setForm] = useState({
    design: item?.design || "",
    code: item?.code || "",
    weight: item?.weight ?? "",
  });

  if (!item) return null;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box edit-modal-box" onClick={(e) => e.stopPropagation()}>
        <p>
          تعديل الطلب
          <span className="edit-modal-sub">
            #{item.code || "—"} · {item.client_name}
          </span>
        </p>
        <div className="edit-form">
          <label className="edit-label">التصميم</label>
          <input
            className="edit-input"
            value={form.design}
            onChange={(e) => setForm({ ...form, design: e.target.value })}
            placeholder="التصميم"
            autoFocus
          />
          <label className="edit-label">الكود</label>
          <input
            className="edit-input"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            placeholder="الكود"
          />
          <label className="edit-label">الوزن (غ)</label>
          <input
            className="edit-input"
            type="number"
            step="0.01"
            min="0"
            value={form.weight}
            onChange={(e) => setForm({ ...form, weight: e.target.value })}
            placeholder="الوزن"
          />
        </div>
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onCancel}>
            إلغاء
          </button>
          <button
            className="btn-save-confirm"
            onClick={() =>
              onSave(item.id, { ...form, client_name: item.client_name })
            }
          >
            حفظ
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Generic Floating Context Menu (portal at root) ───────────────────────────
function CtxMenu({ x, y, items, onClose }) {
  const ref = useRef(null);

  // Keep the menu fully inside the viewport no matter its size
  // (runs before the browser paints; re-checks after paint in case web-font
  // loading changed the menu's width after the first measurement).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const clamp = () => {
      el.style.left =
        Math.max(6, Math.min(x, window.innerWidth - el.offsetWidth - 8)) + "px";
      el.style.top =
        Math.max(6, Math.min(y, window.innerHeight - el.offsetHeight - 8)) +
        "px";
    };
    clamp();
    const raf = requestAnimationFrame(clamp);
    return () => cancelAnimationFrame(raf);
  }, [x, y]);

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const esc = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", close, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);

  return ReactDOM.createPortal(
    <div
      ref={ref}
      className="ctx-menu"
      style={{ top: y, left: x }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {items.map((it, i) =>
        it.header ? (
          <div key={i} className="ctx-header">
            {it.label}
          </div>
        ) : (
          <button
            key={i}
            className={`ctx-item ${it.danger ? "ctx-delete" : ""}`}
            onClick={() => {
              onClose();
              it.action();
            }}
          >
            {it.label}
          </button>
        )
      )}
    </div>,
    document.body
  );
}

// ─── Archive hint — live lookup while typing design + code ──────────────────
// If the typed name+code already exists in the archive, show its file number
// with a one-click copy button.
function ArchiveHint({ design, code, onCopy }) {
  const key = `${(design || "").trim()}${(code || "").trim()}`.trim();
  const [hit, setHit] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!key || key.length < 2) {
        if (!cancelled) setHit(null);
        return;
      }
      try {
        // spec-token-blind, space-blind, case-blind: the archive treats
        // "مريم مع سلسلة469" == "مريم469" == "رحلة750469" == "رحلة469" ==
        // "Mayar001" == "mayar001" — chain words, karat marks and فضة are
        // order info, never part of the archived name. The raw spelling is
        // queried first, then the CLEANER candidates (the spec words are
        // stripped HERE, in the frontend) — so the hint works even when the
        // deployed backend is an older one that doesn't strip them itself.
        const nk = normKey(key);
        for (const q of archiveQueryCandidates(key)) {
          const res = await api.get("/archive/search", { params: { q } });
          if (cancelled) return;
          const rows = sortArchiveRows(
            (res.data?.data || []).filter((r) => normKey(r.search_key) === nk)
          );
          if (rows.length) {
            setHit({
              file: rows[0].storage_file,
              date: rows[0].order_date,
              count: rows.length,
            });
            return;
          }
        }
        if (!cancelled) setHit(null);
      } catch {
        if (!cancelled) setHit(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  if (!hit) return null;
  return (
    <button
      type="button"
      className="archive-hint"
      title={
        (hit.date ? `تاريخ الطلب: ${fmtArchiveDate(hit.date)} — ` : "") +
        (hit.count > 1 ? `${hit.count} ملفات — ` : "") +
        "انقر للنسخ"
      }
      onClick={() => onCopy(hit.file)}
    >
      <span className="archive-hint-icon">📁</span>
      <span className="archive-hint-text">
        موجود في الأرشيف — <b className="mono">{hit.file || "—"}</b>
      </span>
      <span className="archive-hint-copy">📋 نسخ</span>
    </button>
  );
}

// ─── Responsive column count (must match the CSS breakpoints) ────────────────
function useColumnCount() {
  const calc = () => {
    const w = typeof window === "undefined" ? 1280 : window.innerWidth;
    if (w <= 640) return 1;
    if (w <= 1100) return 2;
    if (w <= 1400) return 3;
    return 4;
  };
  const [count, setCount] = useState(calc);
  useEffect(() => {
    const onResize = () => setCount(calc());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return count;
}

// ─── Card layout persistence ─────────────────────────────────────────────────
const LAYOUT_KEY = (date) => `jt-card-layout-${date}`;

function loadSavedLayout(date) {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY(date));
    const saved = raw ? JSON.parse(raw) : null;
    if (Array.isArray(saved) && saved.every((c) => Array.isArray(c))) return saved;
  } catch {
    /* ignore */
  }
  return null;
}

/** Merge the saved layout with the current client list (keeps positions). */
function reconcileColumns(prev, clients, nCols) {
  const base = Array.isArray(prev) ? prev.filter((c) => Array.isArray(c)) : [];
  let cols = base.map((col) => [...col].filter((c) => clients.includes(c)));
  while (cols.length < nCols) cols.push([]);
  if (cols.length > nCols) {
    const extra = cols.slice(nCols).flat();
    cols = cols.slice(0, nCols);
    cols[nCols - 1] = [...cols[nCols - 1], ...extra];
  }
  const present = new Set(cols.flat());
  for (const c of clients) {
    if (present.has(c)) continue;
    let mi = 0;
    for (let i = 1; i < cols.length; i++) {
      if (cols[i].length < cols[mi].length) mi = i;
    }
    cols[mi].push(c);
  }
  const unchanged =
    Array.isArray(prev) &&
    prev.length === cols.length &&
    prev.every(
      (pc, i) =>
        pc.length === cols[i].length && pc.every((x, j) => x === cols[i][j])
    );
  return unchanged ? prev : cols;
}

// ─── Card drag & drop (pointer-based — works with mouse AND touch) ───────────
// Cards can be moved anywhere: any column, any position. The layout is kept
// in `columns` (array of columns, each an array of client names).
function useCardDrag({ gridRef, columnsRef, groupedRef, setColumns }) {
  const [drag, setDrag] = useState(null); // { client, x, y, w }
  const [dropTarget, setDropTarget] = useState(null); // { col, idx }
  const dragRef = useRef(null);
  const dropTargetRef = useRef(null);

  // Handlers are created once (stable identity) — they only touch refs and
  // setters, so they never go stale.
  const [handlers] = useState(() => {
    const handlers = {};

    handlers.computeDropTarget = (x, y, draggingClient) => {
      const grid = gridRef.current;
      if (!grid) return null;
      const colEls = Array.from(
        grid.querySelectorAll(":scope > .cards-column")
      );
      if (!colEls.length) return null;

      const gridRect = grid.getBoundingClientRect();
      const cx = Math.min(Math.max(x, gridRect.left), gridRect.right - 1);

      let targetCol = 0;
      let found = false;
      let bestDist = Infinity;
      colEls.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        if (cx >= r.left && cx <= r.right) {
          targetCol = i;
          found = true;
        } else if (!found) {
          const d = cx < r.left ? r.left - cx : cx - r.right;
          if (d < bestDist) {
            bestDist = d;
            targetCol = i;
          }
        }
      });

      const colEl = colEls[targetCol];
      const colArr = columnsRef.current[targetCol] || [];
      const noDragArr = colArr.filter((c) => c !== draggingClient);
      const cardEls = Array.from(
        colEl.querySelectorAll(":scope > .client-card")
      ).filter((el) => el.dataset.client !== draggingClient);
      if (!cardEls.length) return { col: targetCol, idx: noDragArr.length };

      let insertAt = cardEls.length;
      for (let i = 0; i < cardEls.length; i++) {
        const r = cardEls[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) {
          insertAt = i;
          break;
        }
      }
      const renderedNoDrag = colArr.filter(
        (c) => c !== draggingClient && groupedRef.current[c]
      );
      const beforeClient = renderedNoDrag[insertAt];
      const idx =
        beforeClient !== undefined
          ? noDragArr.indexOf(beforeClient)
          : noDragArr.length;
      return { col: targetCol, idx: Math.max(0, idx) };
    };

    handlers.move = (e) => {
      const info = dragRef.current;
      if (!info || info.pointerId !== e.pointerId) return;
      const dx = e.clientX - info.startX;
      const dy = e.clientY - info.startY;
      if (!info.active) {
        if (Math.hypot(dx, dy) < 6) return;
        info.active = true;
        document.body.classList.add("cards-dragging");
        setDrag({ client: info.client, x: e.clientX, y: e.clientY, w: info.w });
      }
      setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d));
      const target = handlers.computeDropTarget(
        e.clientX,
        e.clientY,
        info.client
      );
      const cur = dropTargetRef.current;
      if (
        (target && (!cur || cur.col !== target.col || cur.idx !== target.idx)) ||
        (!target && cur)
      ) {
        dropTargetRef.current = target;
        setDropTarget(target);
      }
    };

    handlers.up = (e) => {
      const info = dragRef.current;
      if (!info || info.pointerId !== e.pointerId) return;
      handlers.end(true);
    };

    handlers.cancel = (e) => {
      const info = dragRef.current;
      if (!info || info.pointerId !== e.pointerId) return;
      handlers.end(false);
    };

    handlers.end = (apply) => {
      const info = dragRef.current;
      if (!info) return;
      dragRef.current = null;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);
      document.body.classList.remove("cards-dragging");

      if (apply && info.active && dropTargetRef.current) {
        const { col, idx } = dropTargetRef.current;
        setColumns((prev) => {
          const cols = (Array.isArray(prev) ? prev : []).map((c) =>
            c.filter((x) => x !== info.client)
          );
          while (cols.length < col + 1) cols.push([]);
          const t = Math.min(col, cols.length - 1);
          const arr = cols[t] || [];
          const i = Math.max(0, Math.min(idx, arr.length));
          arr.splice(i, 0, info.client);
          return cols;
        });
      }
      dropTargetRef.current = null;
      setDropTarget(null);
      setDrag(null);

      // swallow the click that follows a real drag (avoid opening menus)
      if (info.active) {
        const swallow = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
        };
        document.addEventListener("click", swallow, {
          capture: true,
          once: true,
        });
        setTimeout(
          () =>
            document.removeEventListener("click", swallow, { capture: true }),
          150
        );
      }
    };

    handlers.start = (e, client) => {
      if (dragRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const cardEl =
        e.currentTarget && e.currentTarget.closest
          ? e.currentTarget.closest(".client-card")
          : null;
      if (!cardEl) return;
      const rect = cardEl.getBoundingClientRect();
      dragRef.current = {
        client,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        w: rect.width,
        active: false,
      };
      window.addEventListener("pointermove", handlers.move);
      window.addEventListener("pointerup", handlers.up);
      window.addEventListener("pointercancel", handlers.cancel);
    };

    return handlers;
  });

  return { drag, dropTarget, startDrag: handlers.start };
}

// ─── Order Row ───────────────────────────────────────────────────────────────
function OrderRow({
  o,
  onToggle,
  onArchive,
  onMenu,
  onCodesMenu,
  readOnly,
  movedToDate, // set = this order was carried to another day (shown on its original day)
  archiveHit,
  onCopyFile,
}) {
  const isCutSent = !!o.is_cut_sent;
  // karat / silver / chain badges parsed out of the design text (display only)
  const { name: designName, karats, silver, chain } = useMemo(
    () => parseDesignSpecs(o.design),
    [o.design]
  );

  // ─── Instant hover tooltips (no delay) — ONE portal serves BOTH chips ──
  // The archive folder chip (its file number) and the creator avatar (who
  // wrote the order) share one tooltip state; the kind carries its own
  // geometry — the estimated tooltip height for the flip-above check and
  // the half-width used to clamp the tooltip center inside the viewport.
  const [tip, setTip] = useState(null);
  const showTip = (kind, h, half) => (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const above = r.bottom + h + 8 > vh; // flip up when close to the bottom
    let cx = r.left + r.width / 2; // centered under/over the chip
    cx = Math.min(Math.max(cx, half), Math.max(vw - half, half)); // clamp
    setTip({ kind, cx, top: above ? r.top - 6 : r.bottom + 6, above });
  };
  const hideTip = () => setTip(null);
  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener("scroll", hide, true); // any scroll closes it
    return () => window.removeEventListener("scroll", hide, true);
  }, [tip]);

  const openMenu = (e) => {
    // In read-only (past) days a LEFT click does nothing — only right-click
    // opens the menu, which offers "نقل إلى اليوم".
    if (readOnly && e.type === "click") return;
    e.preventDefault();
    e.stopPropagation();
    onMenu({ x: e.clientX, y: e.clientY, order: o });
  };

  return (
    <div
      className={`order-item
        ${o.is_drawn ? "drawn-bg" : ""}
        ${isCutSent ? "cut-sent-row" : ""}
        ${!readOnly ? "order-item-clickable" : ""}
      `}
      onClick={openMenu}
      onContextMenu={openMenu}
    >
      {isCutSent && <div className="cut-sent-line" />}
      <span className="order-code">#{o.code}</span>
      {movedToDate && (
        <span
          className="moved-chip"
          title={`⏩ نُقل هذا الطلب إلى ملف يوم ${fmtArchiveDate(movedToDate)}`}
        >
          ⏩ اليوم
        </span>
      )}
      {/* ONE LINE per row, always — every element has its OWN fixed slot:
          code → ⏩ moved → the order name → chain → karat/silver → archive
          chip → weight → status → creator avatar. The name is the only
          flexible piece: it absorbs the row's leftover width (so the slots
          after it line up in one clean column with the rows above and
          below) and ellipsizes when the card is narrow — nothing ever
          wraps to a second line. parseDesignSpecs never returns an empty
          name for a non-empty design (token-only designs fall back to
          their raw text), so the row can never end up nameless. */}
      <span className="order-name">
        {designName || <em className="empty-field">—</em>}
      </span>
      {chain && (
        <span
          className={`chain-badge ${chain === "rough" ? "cb-rough" : "cb-plain"}`}
          aria-label={chain === "rough" ? "سلسلة خشينة" : "سلسلة"}
          title={
            chain === "rough"
              ? "سلسلة خشينة — الطلب يحتاج سلسلة خشينة (الشارة البرونزية)"
              : "سلسلة — الطلب يحتاج سلسلة عادية (الشارة الزرقاء)"
          }
        >
          {/* ICON-ONLY (26px — same footprint as the archive folder chip):
              its own slot right after the name, so it can never crowd the
              name or sit on top of the karat badge. Plain chain = a fine
              two-link icon in steel blue; rough chain = a beaded
              heavy-chain icon in bronze. The tooltip says which kind. */}
          <svg className="cb-link" viewBox="0 0 24 24" aria-hidden="true">
            {chain === "rough" ? (
              /* beaded heavy chain — سلسلة خشينة / خشنة */
              <path
                fill="currentColor"
                d="M3.1 12a2.9 2.9 0 1 1 5.8 0 2.9 2.9 0 0 1-5.8 0Zm6 0a2.9 2.9 0 1 1 5.8 0 2.9 2.9 0 0 1-5.8 0Zm6 0a2.9 2.9 0 1 1 5.8 0 2.9 2.9 0 0 1-5.8 0Z"
              />
            ) : (
              /* fine chain link — سلسلة عادية */
              <path
                fill="currentColor"
                d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"
              />
            )}
          </svg>
        </span>
      )}
      {karats.map((k) => (
        <span
          key={k}
          className={`karat-badge ${k === "925" ? "kb-silver" : "kb-gold"}`}
          title={k === "925" ? "عيار 925 — فضة" : "عيار الذهب"}
        >
          {k}
        </span>
      ))}
      {silver && (
        <span className="karat-badge kb-silver" title="فضة">
          فضة
        </span>
      )}
      {archiveHit && (
        <button
          type="button"
          className="archive-hit-chip"
          aria-label={`رقم الملف في الأرشيف: ${archiveHit.file || "—"}${
            archiveHit.count > 1 ? ` — ${archiveHit.count} ملفات` : ""
          } — انقر للنسخ`}
          onMouseEnter={showTip("archive", 128, 134)}
          onMouseLeave={hideTip}
          onFocus={showTip("archive", 128, 134)}
          onBlur={hideTip}
          onClick={(e) => {
            e.stopPropagation();
            onCopyFile(archiveHit.file);
          }}
          onContextMenu={(e) => {
            // Right-click → dropdown with ALL the file numbers of this design
            e.preventDefault();
            e.stopPropagation();
            hideTip();
            onCodesMenu(e, archiveHit);
          }}
        >
          <svg className="ahc-folder" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"
            />
          </svg>
          {archiveHit.count > 1 && (
            <span className="ahc-count">{archiveHit.count}</span>
          )}
        </button>
      )}
      <span className="order-weight">
        {parseFloat(o.weight || 0).toFixed(1)}غ
      </span>
      <div className="status-btns">
        <button
          title="رسم"
          className={`s-btn ${o.is_drawn ? "active-drawn" : ""}`}
          onClick={(e) => { e.stopPropagation(); !readOnly && onToggle(o.id, "is_drawn", o.is_drawn); }}
          style={readOnly ? { opacity: 0.5, cursor: "default" } : {}}
        >
          ●
        </button>
        <button
          title="تم حساب الوزن"
          className={`s-btn ${o.is_weighed ? "active-weighed" : ""}`}
          onClick={(e) => { e.stopPropagation(); !readOnly && onToggle(o.id, "is_weighed", o.is_weighed); }}
          style={readOnly ? { opacity: 0.5, cursor: "default" } : {}}
        >
          ⚖
        </button>
        <button
          title="أُرسل للقطع"
          className={`s-btn ${isCutSent ? "active-cut-sent" : ""}`}
          onClick={(e) => { e.stopPropagation(); !readOnly && onToggle(o.id, "is_cut_sent", o.is_cut_sent); }}
          style={readOnly ? { opacity: 0.5, cursor: "default" } : {}}
        >
          ✂
        </button>
        <button
          title={o.is_archived ? "إزالة من الأرشيف" : "إضافة إلى الأرشيف"}
          className={`s-btn ${o.is_archived ? "active-archived" : ""}`}
          onClick={(e) => { e.stopPropagation(); !readOnly && onArchive(o); }}
          style={readOnly ? { opacity: 0.5, cursor: "default" } : {}}
        >
          🗄
        </button>
      </div>
      {o.creator && (
        // ICON-ONLY creator mark: the name (Maro / Mstt / فاطمة…) no
        // longer sits on the row — the colored bubble alone says who wrote
        // the order (each user has a stable color), and hovering it pops
        // the instant tooltip with the full name. That hands a whole
        // name-width of space back to the order line.
        <span
          className="creator-chip"
          aria-label={`كتب هذا الطلب: ${o.creator} — مرّر الفأرة لرؤية الاسم`}
          onMouseEnter={showTip("creator", 64, 90)}
          onMouseLeave={hideTip}
        >
          <UserAvatar name={o.creator} className="creator-avatar" />
        </span>
      )}
      {tip &&
        ReactDOM.createPortal(
          tip.kind === "creator" ? (
            <div
              className={`archive-tip tip-creator${tip.above ? " at-above" : ""}`}
              role="tooltip"
              style={{
                left: tip.cx,
                top: tip.top,
                borderColor: userColorOf(o.creator).bd,
              }}
            >
              <span className="at-who">
                <UserAvatar name={o.creator} className="at-who-avatar" />
                <b
                  className="at-who-name"
                  dir="auto"
                  style={{ color: userColorOf(o.creator).ink }}
                >
                  {o.creator}
                </b>
              </span>
              <span className="at-hint">كتب هذا الطلب</span>
            </div>
          ) : (
            <div
              className={`archive-tip${tip.above ? " at-above" : ""}`}
              role="tooltip"
              style={{ left: tip.cx, top: tip.top }}
            >
              <span className="at-file" dir="ltr">
                {archiveHit.file || "—"}
              </span>
              <span className="at-meta">
                {archiveHit.date
                  ? `أحدث ملف — ${fmtArchiveDate(archiveHit.date)}`
                  : "أحدث ملف"}
                {archiveHit.count > 1
                  ? ` · ${archiveHit.count} ملفات في الأرشيف`
                  : ""}
              </span>
              <span className="at-hint">
                انقر للنسخ · زر الفأرة الأيمن لعرضها كلها
              </span>
            </div>
          ),
          document.body
        )}
    </div>
  );
}

// ─── Client Card ─────────────────────────────────────────────────────────────
function ClientCard({
  client,
  list,
  quickForm,
  setQuickForm,
  onSubmit,
  onToggle,
  onArchive,
  onMenu,
  onCardMenu,
  onCodesMenu,
  readOnly,
  isCapital,
  filterRegion,
  viewingDate,
  today,
  archiveHits,
  onCopyFile,
  isDragOrigin,
  startDrag,
}) {
  const qf = quickForm[client] || {};
  const doneCount = list.filter((o) => o.is_drawn).length;
  const weighedCount = list.filter((o) => o.is_weighed).length;
  const cutCount = list.filter((o) => o.is_cut_sent).length;
  const archivedCount = list.filter((o) => o.is_archived).length;

  // Highlight العاصمة cards only in الكل view
  const highlightCapital = isCapital && filterRegion === "الكل";

  // Keeps the fast-entry flow going: after Enter adds the order, the cursor
  // jumps straight back to التصميم — no mouse needed between orders.
  const designInputRef = useRef(null);
  const handleQuickFormSubmit = (e) => {
    onSubmit(e, client);
    designInputRef.current?.focus();
  };

  // Right-click anywhere on the card (except its inputs / order rows) opens
  // the card menu — "نقل البطاقة إلى اليوم".
  const handleCardContextMenu = (e) => {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return; // keep the native paste menu
    e.preventDefault();
    onCardMenu(e, client);
  };

  return (
    <div
      className={`client-card
        ${isDragOrigin ? "card-drag-origin" : ""}
        ${highlightCapital ? "card-capital" : ""}
      `}
      data-client={client}
      onContextMenu={handleCardContextMenu}
    >
      {/* Drag handle — drag the card anywhere */}
      <div
        className="drag-handle"
        title="اسحب لتحريك البطاقة"
        onPointerDown={(e) => startDrag(e, client)}
      >
        ⠿
      </div>

      <div className="card-header">
        <div
          className="card-title-row"
          title="اسحب لتحريك البطاقة"
          onPointerDown={(e) => startDrag(e, client)}
        >
          <span className="card-avatar">{client[0]}</span>
          <span className="card-client-name">{client}</span>
        </div>
        <div className="card-meta">
          <span className="badge badge-total">{list.length}</span>
          {weighedCount > 0 && (
            <span className="badge badge-weighed">⚖{weighedCount}</span>
          )}
          {cutCount > 0 && (
            <span className="badge badge-cut">✂{cutCount}</span>
          )}
          {archivedCount > 0 && (
            <span className="badge badge-archived">🗄{archivedCount}</span>
          )}
          {doneCount > 0 && (
            <span className="badge badge-done">✓{doneCount}</span>
          )}
          {highlightCapital && (
            <span className="badge badge-capital">العاصمة</span>
          )}
        </div>
      </div>
      {!readOnly && (
        <>
          <form className="quick-add-form" onSubmit={handleQuickFormSubmit}>
            <input
              ref={designInputRef}
              className="qa-design"
              placeholder="التصميم"
              value={qf.designName || ""}
              onChange={(e) =>
                setQuickForm((p) => ({
                  ...p,
                  [client]: { ...qf, designName: e.target.value },
                }))
              }
            />
            <input
              className="qa-code"
              placeholder="كود"
              value={qf.code || ""}
              onChange={(e) =>
                setQuickForm((p) => ({
                  ...p,
                  [client]: { ...qf, code: e.target.value },
                }))
              }
            />
            <input
              className="qa-weight"
              type="number"
              step="0.01"
              min="0"
              placeholder="وزن"
              value={qf.weight || ""}
              onChange={(e) =>
                setQuickForm((p) => ({
                  ...p,
                  [client]: { ...qf, weight: e.target.value },
                }))
              }
            />
            <button type="submit" className="qa-btn">
              +
            </button>
          </form>
          <ArchiveHint
            design={qf.designName}
            code={qf.code}
            onCopy={onCopyFile}
          />
        </>
      )}
      <div className="orders-list">
        {list.length === 0 && <div className="empty-list">لا توجد طلبات</div>}
        {list.map((o) => (
          <OrderRow
            key={o.id}
            o={o}
            onToggle={onToggle}
            onArchive={onArchive}
            onMenu={onMenu}
            onCodesMenu={onCodesMenu}
            readOnly={readOnly}
            movedToDate={
              // mark "gone to the next day" only on the order's ORIGINAL day
              o.moved_to_date && o.order_date === (viewingDate || today)
                ? o.moved_to_date
                : null
            }
            archiveHit={archiveHits[orderCiKeyOf(o)] || null}
            onCopyFile={onCopyFile}
          />
        ))}
      </div>
      <div className="card-footer">
        <span>
          {list.reduce((s, o) => s + parseFloat(o.weight || 0), 0).toFixed(2)}غ
          مجموع
        </span>
      </div>
    </div>
  );
}

// ─── Archive Search (inline toolbar dropdown — shows ALL matches) ─────────────
function ArchiveSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [focused, setFocused] = useState(false);
  const [coords, setCoords] = useState(null);
  const debounceRef = useRef(null);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim()) {
      setResults([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        // The query may carry spec words (مع سلسلة / سلسلة خشينة / فضة /
        // 750 …) the stored keys don't use — so the search itself IGNORES
        // them: the raw text is queried first, then the cleaner spellings,
        // and "سارة مع سلسلة 469" is searched as "سارة469" — no matter
        // which backend version answers (the words are stripped HERE too).
        let rows = [];
        for (const q of archiveQueryCandidates(query.trim())) {
          try {
            const res = await api.get("/archive/search", {
              params: { q },
            });
            rows =
              res.data.success && Array.isArray(res.data.data)
                ? res.data.data
                : [];
          } catch {
            rows = [];
          }
          if (rows.length) break;
        }
        setResults(rows);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  // Close dropdown when clicking outside (checks both the input wrapper and the portal dropdown)
  useEffect(() => {
    const close = (e) => {
      const insideInput = wrapRef.current && wrapRef.current.contains(e.target);
      const insideDropdown = e.target.closest?.(".archive-dropdown");
      if (!insideInput && !insideDropdown) setFocused(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const updateCoords = () => {
    if (!inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    setCoords({ top: rect.bottom + 6, left: rect.left, width: rect.width });
  };

  // Keep the dropdown glued to the input on scroll/resize while open
  useEffect(() => {
    if (!focused) return;
    updateCoords();
    window.addEventListener("scroll", updateCoords, true);
    window.addEventListener("resize", updateCoords);
    return () => {
      window.removeEventListener("scroll", updateCoords, true);
      window.removeEventListener("resize", updateCoords);
    };
  }, [focused]);

  const showDropdown = focused && query.trim().length > 0 && coords;

  return (
    <div className="archive-search-wrap" ref={wrapRef}>
      <input
        ref={inputRef}
        className="archive-search-input-inline"
        placeholder="🔍 البحث في الأرشيف — اكتب الكود + الرقم أو رقم الملف..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => {
          setFocused(true);
          updateCoords();
        }}
      />
      {showDropdown &&
        ReactDOM.createPortal(
          <div
            className="archive-dropdown"
            style={{
              top: coords.top,
              left: coords.left,
              width: Math.max(coords.width, 360),
            }}
          >
            {loading && <div className="archive-dropdown-msg">جاري البحث...</div>}
            {!loading && results.length === 0 && (
              <div className="archive-dropdown-msg archive-dropdown-empty">
                ❌ لا توجد نتيجة لهذا الطلب
              </div>
            )}
            {!loading && results.length > 0 && (
              <>
                <div className="archive-dropdown-head">
                  <span className="adh-key">الكود + الرقم</span>
                  <span className="adh-file">رقم الملف</span>
                  <span className="adh-date">التاريخ</span>
                </div>
                {results.map((r, i) => (
                  <div
                    className="archive-dropdown-item"
                    key={`${r.id ?? r.search_key}-${i}`}
                  >
                    <span className="archive-item-key mono">{r.search_key}</span>
                    <span className="archive-item-file">{r.storage_file || "—"}</span>
                    <span className="archive-item-date">
                      {fmtArchiveDate(r.order_date)}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

// ─── Full Archive Modal (3 columns: key / file / date) ────────────────────────
function ArchiveModal({ onClose, addToast }) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const PAGE = 100;
  const debounceRef = useRef(null);

  const load = useCallback(
    (q, offset) =>
      api
        .get("/archive/all", { params: { q: q.trim(), limit: PAGE, offset } })
        .then((r) => r.data),
    []
  );

  // initial load + reload on search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await load(query, 0);
        if (data.success) {
          setRows(data.data);
          setTotal(data.total);
        }
      } catch {
        addToast("❌ تعذّر جلب الأرشيف", "error");
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [query, load, addToast]);

  const loadMore = async () => {
    if (rows.length >= total || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await load(query, rows.length);
      if (data.success) setRows((prev) => [...prev, ...data.data]);
    } catch {
      /* silent */
    } finally {
      setLoadingMore(false);
    }
  };

  const onScroll = (e) => {
    const el = e.target;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) loadMore();
  };

  const handleExportAll = async () => {
    setExporting(true);
    try {
      const res = await api.get("/archive/all", {
        params: { q: query.trim(), all: 1 },
      });
      if (res.data.success && res.data.data.length) {
        exportArchiveToExcel(res.data.data);
        addToast(`✅ تم تصدير ${res.data.data.length} سجل`);
      } else {
        addToast("لا توجد سجلات للتصدير", "error");
      }
    } catch {
      addToast("❌ خطأ في التصدير", "error");
    } finally {
      setExporting(false);
    }
  };

  return ReactDOM.createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="archive-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="archive-modal-header">
          <div className="archive-modal-title">
            📚 الأرشيف الكامل
            <span className="archive-modal-count">{total} سجل</span>
          </div>
          <button className="archive-modal-close" onClick={onClose} title="إغلاق">
            ✕
          </button>
        </div>

        <div className="archive-modal-toolbar">
          <input
            className="edit-input"
            placeholder="🔍 بحث — الكود+الرقم أو رقم الملف..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <button
            className="btn-save-confirm archive-export-all-btn"
            onClick={handleExportAll}
            disabled={exporting}
          >
            {exporting ? "جاري التصدير..." : "⬇ تصدير الكل Excel"}
          </button>
        </div>

        <div className="archive-modal-list" onScroll={onScroll}>
          <div className="archive-modal-row archive-modal-row-head">
            <span className="am-key">الكود + الرقم</span>
            <span className="am-file">رقم الملف</span>
            <span className="am-date">التاريخ</span>
          </div>
          {loading ? (
            <div className="archive-dropdown-msg">جاري التحميل...</div>
          ) : rows.length === 0 ? (
            <div className="archive-dropdown-msg archive-dropdown-empty">
              ❌ لا توجد سجلات
            </div>
          ) : (
            rows.map((r, i) => (
              <div className="archive-modal-row" key={`${r.id}-${i}`}>
                <span className="am-key mono">{r.search_key}</span>
                <span className="am-file">{r.storage_file || "—"}</span>
                <span className="am-date">{fmtArchiveDate(r.order_date)}</span>
              </div>
            ))
          )}
          {loadingMore && (
            <div className="archive-dropdown-msg">جاري تحميل المزيد...</div>
          )}
          {!loading && rows.length > 0 && rows.length < total && !loadingMore && (
            <button className="archive-loadmore-btn" onClick={loadMore}>
              تحميل المزيد ({rows.length}/{total})
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ─── Users Modal (admin only — create accounts for the team) ────────────────
function UsersModal({ onClose, addToast }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ username: "", password: "", isAdmin: false });
  const [creating, setCreating] = useState(false);
  const [resetFor, setResetFor] = useState(null); // user currently being reset
  const [newPw, setNewPw] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null); // id awaiting delete confirm

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/auth/users");
      if (res.data?.success) setUsers(res.data.data || []);
    } catch {
      addToast("❌ تعذر جلب المستخدمين", "error");
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const createUser = async (e) => {
    e.preventDefault();
    const uname = form.username.trim();
    if (!uname || form.password.length < 4) {
      addToast("اسم المستخدم وكلمة مرور (4 أحرف على الأقل) مطلوبان", "error");
      return;
    }
    setCreating(true);
    try {
      const res = await api.post("/auth/users", {
        username: uname,
        password: form.password,
        isAdmin: form.isAdmin,
      });
      if (res.data?.success) {
        addToast(`✅ أُنشئ الحساب: ${uname}`);
        setForm({ username: "", password: "", isAdmin: false });
        load();
      }
    } catch (err) {
      addToast(err.response?.data?.message || "❌ خطأ في إنشاء الحساب", "error");
    } finally {
      setCreating(false);
    }
  };

  const applyReset = async () => {
    if (!resetFor || newPw.length < 4) {
      addToast("كلمة المرور الجديدة قصيرة جداً", "error");
      return;
    }
    setResetBusy(true);
    try {
      await api.patch(`/auth/users/${resetFor.id}`, { password: newPw });
      addToast(`✅ غُيّرت كلمة مرور ${resetFor.username}`);
      setResetFor(null);
      setNewPw("");
    } catch (err) {
      addToast(err.response?.data?.message || "❌ خطأ في التغيير", "error");
    } finally {
      setResetBusy(false);
    }
  };

  const toggleAdmin = async (u) => {
    try {
      await api.patch(`/auth/users/${u.id}`, { isAdmin: !u.is_admin });
      addToast(u.is_admin ? `↩️ ${u.username} لم يعد مديراً` : `👑 ${u.username} أصبح مديراً`);
      load();
    } catch (err) {
      addToast(err.response?.data?.message || "❌ خطأ في التحديث", "error");
    }
  };

  const deleteUser = async (u) => {
    try {
      await api.delete(`/auth/users/${u.id}`);
      addToast(`🗑 حُذف الحساب: ${u.username}`);
      setConfirmDel(null);
      load();
    } catch (err) {
      addToast(err.response?.data?.message || "❌ خطأ في الحذف", "error");
      setConfirmDel(null);
    }
  };

  return ReactDOM.createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="users-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="archive-modal-header">
          <div className="archive-modal-title">
            👥 المستخدمون
            <span className="archive-modal-count">{users.length} حساب</span>
          </div>
          <button className="archive-modal-close" onClick={onClose} title="إغلاق">
            ✕
          </button>
        </div>

        {/* create a new account */}
        <form className="users-add-form" onSubmit={createUser}>
          <input
            className="edit-input"
            placeholder="اسم المستخدم الجديد"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
          <input
            className="edit-input"
            type="password"
            placeholder="كلمة المرور"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <label className="users-admin-check">
            <input
              type="checkbox"
              checked={form.isAdmin}
              onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })}
            />
            <span>👑 مدير</span>
          </label>
          <button type="submit" className="btn-save-confirm" disabled={creating}>
            {creating ? "..." : "+ إنشاء"}
          </button>
        </form>

        <div className="archive-modal-list users-list">
          {loading ? (
            <div className="archive-dropdown-msg">جاري التحميل...</div>
          ) : (
            users.map((u) => (
              <div className="users-row" key={u.id}>
                <UserAvatar name={u.username} className="users-avatar" />
                <span
                  className="users-name"
                  style={{ color: userColorOf(u.username).ink }}
                >
                  {u.username}
                </span>
                {u.is_admin && <span className="users-badge">👑 مدير</span>}
                <span className="users-date">
                  {u.created_at
                    ? new Date(u.created_at).toLocaleDateString("ar-DZ", {
                        timeZone: GMT_TIMEZONE,
                      })
                    : ""}
                </span>

                {resetFor?.id === u.id ? (
                  <span className="users-reset-inline">
                    <input
                      type="password"
                      placeholder="كلمة مرور جديدة"
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      autoFocus
                    />
                    <button
                      className="btn-save-confirm"
                      onClick={applyReset}
                      disabled={resetBusy}
                    >
                      حفظ
                    </button>
                    <button
                      className="btn-cancel"
                      onClick={() => {
                        setResetFor(null);
                        setNewPw("");
                      }}
                    >
                      إلغاء
                    </button>
                  </span>
                ) : confirmDel === u.id ? (
                  <span className="users-actions">
                    <button className="btn-delete-confirm" onClick={() => deleteUser(u)}>
                      تأكيد الحذف؟
                    </button>
                    <button className="btn-cancel" onClick={() => setConfirmDel(null)}>
                      إلغاء
                    </button>
                  </span>
                ) : (
                  <span className="users-actions">
                    <button
                      className="users-act"
                      title="تغيير كلمة المرور"
                      onClick={() => {
                        setResetFor(u);
                        setNewPw("");
                      }}
                    >
                      🔑
                    </button>
                    <button
                      className="users-act"
                      title={u.is_admin ? "إزالة الإدارة" : "تعيين مديراً"}
                      onClick={() => toggleAdmin(u)}
                    >
                      {u.is_admin ? "↩️" : "👑"}
                    </button>
                    <button
                      className="users-act users-act-danger"
                      title="حذف الحساب"
                      onClick={() => setConfirmDel(u.id)}
                    >
                      🗑
                    </button>
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ─── Change own password ─────────────────────────────────────────────────────
function ChangePasswordModal({ onClose, addToast }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [confirm2, setConfirm2] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (next.length < 4) {
      addToast("كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل", "error");
      return;
    }
    if (next !== confirm2) {
      addToast("كلمتا المرور غير متطابقتين", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await api.post("/auth/change-password", {
        currentPassword: cur,
        newPassword: next,
      });
      if (res.data?.success) {
        addToast("✅ تم تغيير كلمة المرور");
        onClose();
      }
    } catch (err) {
      addToast(err.response?.data?.message || "❌ خطأ في التغيير", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-box edit-modal-box pw-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <p>
          🔑 تغيير كلمة المرور
          <span className="edit-modal-sub">حسابك الشخصي</span>
        </p>
        <div className="edit-form">
          <label className="edit-label">كلمة المرور الحالية</label>
          <input
            className="edit-input"
            type="password"
            value={cur}
            onChange={(e) => setCur(e.target.value)}
            autoFocus
          />
          <label className="edit-label">كلمة المرور الجديدة</label>
          <input
            className="edit-input"
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
          <label className="edit-label">تأكيد كلمة المرور الجديدة</label>
          <input
            className="edit-input"
            type="password"
            value={confirm2}
            onChange={(e) => setConfirm2(e.target.value)}
          />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-cancel" onClick={onClose}>
            إلغاء
          </button>
          <button type="submit" className="btn-save-confirm" disabled={busy}>
            {busy ? "..." : "حفظ"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Sidebar ─────────────────────────────────────────────────────────────────
function Sidebar({
  todaySession,
  sessions,
  viewingDate,
  onSelectDate,
  onExport,
  onSessionMenu,
  isOpen,
  onClose,
}) {
  // "today" in GMT — same day the backend numbers files by
  const today = gmtDateISO();

  return (
    <>
      {isOpen && <div className="sidebar-overlay" onClick={onClose} />}
      <aside className={`sidebar ${isOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-today">
          <div className="sidebar-today-label">
            ملف اليوم
            {todaySession && (
              <span className="sidebar-today-code">
                {" "}
                — {todaySession.session_code}
              </span>
            )}
          </div>
          <button className="export-btn" onClick={() => onExport()} title="تصدير Excel">
            ⬇ تصدير Excel
          </button>
        </div>
        <div className="sidebar-history-label">السجل — 30 يوم</div>
        <div className="sidebar-list">
          {sessions.map((s) => {
            const isActive = viewingDate === s.iso_date;
            return (
              <button
                key={s.id}
                className={`sidebar-item ${isActive ? "sidebar-item-active" : ""}`}
                onClick={() => {
                  onSelectDate(s.iso_date);
                  onClose();
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (s.iso_date !== today) onSessionMenu(e.clientX, e.clientY, s);
                }}
              >
                <span className="si-code">{s.session_code}</span>
                <span className="si-meta">
                  {s.order_count} طلب · {parseFloat(s.total_weight || 0).toFixed(1)}غ
                </span>
              </button>
            );
          })}
          {sessions.length === 0 && (
            <div className="sidebar-empty">لا توجد سجلات</div>
          )}
        </div>
      </aside>
    </>
  );
}

// ─── Main App ────────────────────────────────────────────────────────────────
export default function App() {
  // ─── Login state ───
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);

  const [orders, setOrders] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [todaySession, setTodaySession] = useState(null);
  const [viewingDate, setViewingDate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [confirmItem, setConfirmItem] = useState(null);
  const [editOrder, setEditOrder] = useState(null);
  const [ctxMenu, setCtxMenu] = useState(null); // { x, y, items }
  const [search, setSearch] = useState("");
  const [filterRegion, setFilterRegion] = useState("الكل");

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);

  // ─── Guided tour (first-time explanation) ───
  const [tourOpen, setTourOpen] = useState(false);

  // ─── Theme (light / dark) ───
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("jewelry-theme") || "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("jewelry-theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  // Auto-open the guided tour on each account's FIRST login after this
  // update (admin included). Re-openable anytime via the "؟" button.
  useEffect(() => {
    if (!user || loading) return;
    let seen = true;
    try {
      seen = !!localStorage.getItem(TOUR_DONE_KEY(user.username));
    } catch {
      /* ignore */
    }
    if (seen) return;
    const t = setTimeout(() => setTourOpen(true), 700);
    return () => clearTimeout(t);
  }, [user, loading]);

  const closeTour = useCallback(() => {
    setTourOpen(false);
    try {
      localStorage.setItem(TOUR_DONE_KEY(user?.username), "1");
    } catch {
      /* ignore */
    }
  }, [user]);

  const toggleTheme = () =>
    setTheme((t) => (t === "light" ? "dark" : "light"));

  // ─── Restore a saved login ("ابقني متصلاً") on page load ───
  useEffect(() => {
    onAuthExpired = () => setUser(null); // 401 anywhere → back to login
    const token = readToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    api
      .get("/auth/me")
      .then((res) => {
        if (res.data?.user) setUser(res.data.user);
        else clearToken();
      })
      .catch(() => {
        // network hiccup — trust the saved token for now; if it's really
        // invalid the next request returns 401 and the interceptor logs out
        const fallback = tokenPayload();
        if (fallback) setUser(fallback);
        else clearToken();
      })
      .finally(() => setAuthReady(true));
    return () => {
      onAuthExpired = null;
    };
  }, []);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setUsersOpen(false);
    setPwOpen(false);
    setCtxMenu(null);
  }, []);

  const [mainForm, setMainForm] = useState({
    clientName: "",
    designName: "",
    code: "",
    weight: "",
  });
  const [quickForm, setQuickForm] = useState({});

  const toastId = useRef(0);
  // "today" in GMT — matches the backend's day numbering, so past-day
  // read-only mode and the layout keys agree with the server on every
  // device, whatever its local clock says
  const today = gmtDateISO();
  const isReadOnly = viewingDate !== null && viewingDate !== today;

  const addToast = useCallback((msg, type = "success") => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3000);
  }, []);

  const removeToast = (id) => setToasts((t) => t.filter((x) => x.id !== id));

  // ─── Card layout: free drag & drop between columns ───
  const layoutDate = viewingDate || today;
  const colCount = useColumnCount();
  const [columns, setColumns] = useState([]); // [[client, ...] per column]
  const [layoutFor, setLayoutFor] = useState(null); // date the columns belong to
  const gridRef = useRef(null);
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const groupedRef = useRef({});
  const { drag, dropTarget, startDrag } = useCardDrag({
    gridRef,
    columnsRef,
    groupedRef,
    setColumns,
  });

  // ─── Archive file codes for the current orders (auto lookup) ───
  const [archiveHits, setArchiveHits] = useState({});
  const copyFile = useCallback(
    async (file) => {
      if (!file) return;
      const ok = await copyToClipboard(String(file));
      addToast(
        ok ? `✅ تم نسخ رقم الملف: ${file}` : "❌ تعذّر النسخ",
        ok ? "success" : "error"
      );
    },
    [addToast]
  );

  const fetchSessions = useCallback(async () => {
    try {
      const [todayRes, listRes] = await Promise.all([
        api.get("/sessions/today"),
        api.get("/sessions"),
      ]);
      if (todayRes.data.success) setTodaySession(todayRes.data.data);
      if (listRes.data.success) setSessions(listRes.data.data);
    } catch {
      /* silent */
    }
  }, []);

  const fetchOrders = useCallback(
    async (date = null) => {
      try {
        const targetDate = date || today;
        const res = await api.get("/orders", { params: { date: targetDate } });
        if (res.data.success) {
          setOrders(res.data.data);
        }
      } catch {
        addToast("تعذّر الاتصال بالخادم", "error");
      } finally {
        setLoading(false);
      }
    },
    [addToast, today]
  );

  useEffect(() => {
    if (!user) return; // not logged in yet — nothing to fetch
    fetchSessions();
    // fetch the day being VIEWED (null = today) — otherwise switching to a
    // past day races against a today-refetch and shows the wrong orders
    fetchOrders(viewingDate);
    const iv = setInterval(() => {
      fetchSessions();
      fetchOrders(viewingDate);
    }, 20000);
    return () => clearInterval(iv);
  }, [fetchSessions, fetchOrders, viewingDate, user]);

  const handleSelectDate = (isoDate) => {
    setViewingDate(isoDate === today ? null : isoDate);
    setSearch("");
    fetchOrders(isoDate);
  };

  const handleMainSubmit = async (e) => {
    e.preventDefault();
    try {
      await api.post("/orders", mainForm);
      setMainForm({ clientName: "", designName: "", code: "", weight: "" });
      await fetchOrders(today);
      await fetchSessions();
      addToast("✅ تم إضافة الطلب");
    } catch {
      addToast("❌ خطأ في الحفظ", "error");
    }
  };

  const handleQuickSubmit = async (e, client) => {
    e.preventDefault();
    const qf = quickForm[client] || {};
    const design = String(qf.designName || "").trim();
    const code = String(qf.code || "").trim();
    const weight = String(qf.weight || "").trim();
    // ignore a completely empty submit (Enter pressed too early)
    if (!design && !code && !weight) return;
    // clear the form IMMEDIATELY so the user can keep typing the next order
    // right away (the cursor jumps back to التصميم in the card).
    setQuickForm((p) => ({ ...p, [client]: {} }));
    try {
      await api.post("/orders", {
        clientName: client,
        designName: design,
        code,
        weight,
      });
      await fetchOrders(today);
      await fetchSessions();
      addToast("✅ تم إضافة الطلب");
    } catch {
      // restore what was typed so nothing is lost
      setQuickForm((p) => ({ ...p, [client]: { designName: design, code, weight } }));
      addToast("❌ خطأ في الحفظ", "error");
    }
  };

  const toggleStatus = async (id, field, val) => {
    try {
      await api.patch(`/orders/${id}/status`, {
        [field]: val === 0 || val === false || !val ? 1 : 0,
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === id
            ? { ...o, [field]: val === 0 || val === false || !val ? 1 : 0 }
            : o
        )
      );
    } catch {
      addToast("❌ خطأ في التحديث", "error");
    }
  };

  const toggleArchive = async (order) => {
    const newVal = order.is_archived ? 0 : 1;
    // تحديث فوري للواجهة
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, is_archived: newVal } : o))
    );
    try {
      await api.patch(`/orders/${order.id}/archive`, { archived: newVal });
      addToast(newVal ? "🗄 أُضيف إلى الأرشيف" : "↩️ أُزيل من الأرشيف");
    } catch {
      // تراجع عند الفشل
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id ? { ...o, is_archived: order.is_archived } : o
        )
      );
      addToast("❌ خطأ في الأرشفة", "error");
    }
  };

  const deleteOrder = async () => {
    if (!confirmItem?.id) return;
    try {
      await api.delete(`/orders/${confirmItem.id}`);
      setOrders((p) => p.filter((o) => o.id !== confirmItem.id));
      await fetchSessions();
      addToast("🗑️ تم الحذف");
    } catch {
      addToast("❌ خطأ في الحذف", "error");
    } finally {
      setConfirmItem(null);
    }
  };

  const deleteSession = async () => {
    if (!confirmItem?.sessionId) return;
    try {
      await api.delete(`/sessions/${confirmItem.sessionId}`);
      await fetchSessions();
      if (viewingDate === confirmItem.isoDate) {
        setViewingDate(null);
        fetchOrders(today);
      }
      addToast("🗑️ تم حذف الملف");
    } catch (err) {
      addToast(err.response?.data?.message || "❌ خطأ في الحذف", "error");
    } finally {
      setConfirmItem(null);
    }
  };

  const handleEditSave = async (id, form) => {
    try {
      await api.patch(`/orders/${id}/edit`, {
        design: form.design,
        code: form.code,
        weight: form.weight,
        // unchanged client — sent so old backends keep the order on its card
        client_name: form.client_name,
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === id
            ? {
                ...o,
                design: (form.design || "").trim(),
                code: (form.code || "").trim(),
                weight: parseFloat(form.weight) || 0,
              }
            : o
        )
      );
      await fetchSessions();
      addToast("✅ تم التعديل");
    } catch {
      addToast("❌ خطأ في التعديل", "error");
    } finally {
      setEditOrder(null);
    }
  };

  const handleExport = async (session = null) => {
    // Exporting a specific past session (from the sidebar context menu)
    if (session) {
      try {
        const res = await api.get("/orders", {
          params: { date: session.iso_date },
        });
        const ok = exportToExcel(res.data.data, session.session_code);
        ok
          ? addToast("✅ تم التصدير")
          : addToast("لا توجد طلبات في هذا الملف", "error");
      } catch {
        addToast("❌ خطأ في التصدير", "error");
      }
      return;
    }
    // Export current view
    const sessionForExport = viewingDate
      ? sessions.find((s) => s.iso_date === viewingDate)
      : todaySession;
    if (!sessionForExport) {
      addToast("لا يوجد ملف للتصدير", "error");
      return;
    }
    const ok = exportToExcel(orders, sessionForExport.session_code);
    ok ? addToast("✅ تم التصدير") : addToast("لا توجد طلبات للتصدير", "error");
  };

  // ─── "نقلها الى اليوم" — carry a single order / a whole card to today ───
  const moveOrder = async (order, moveToToday) => {
    try {
      await api.patch(`/orders/${order.id}/move`, {
        moveTo: moveToToday ? "today" : null,
      });
      await fetchOrders(viewingDate);
      addToast(
        moveToToday
          ? "⏩ نُقل الطلب إلى ملف اليوم"
          : "↩️ أُلغي نقل الطلب — عاد إلى يومه الأصلي فقط"
      );
    } catch {
      addToast("❌ تعذّر نقل الطلب", "error");
    }
  };

  const moveClientCard = async (client, undo) => {
    const fromDate = viewingDate || today;
    try {
      const res = await api.post("/orders/move-client", {
        clientName: client,
        fromDate,
        undo,
      });
      const count = res.data?.count ?? 0;
      if (!undo && count === 0) {
        addToast("البطاقة كلها في ملف اليوم بالفعل", "error");
        return;
      }
      await fetchOrders(viewingDate);
      addToast(
        undo
          ? `↩️ أُرجعت البطاقة (${count} طلب) إلى يومها`
          : `⏩ نُقلت البطاقة (${count} طلب) إلى ملف اليوم`
      );
    } catch {
      addToast("❌ تعذّر نقل البطاقة", "error");
    }
  };

  // ─── Order context menu (right-click / click on an order row) ───
  const handleOrderMenu = ({ x, y, order }) => {
    const items = [];
    if (!isReadOnly) {
      // today's file — full editing, plus returning carried orders back
      items.push({ label: "✏️ تعديل الطلب", action: () => setEditOrder(order) });
      if (
        order.moved_to_date &&
        order.moved_to_date === today &&
        order.order_date !== today
      ) {
        items.push({
          label: "↩️ إرجاع الطلب إلى يومه الأصلي",
          action: () => moveOrder(order, false),
        });
      }
      items.push({
        label: "🗑 حذف الطلب",
        danger: true,
        action: () => setConfirmItem(order),
      });
    } else {
      // a past day — offer carrying the order to today / undoing it
      if (order.moved_to_date) {
        items.push({
          label: "↩️ إلغاء النقل إلى اليوم",
          action: () => moveOrder(order, false),
        });
      } else {
        items.push({
          label: "⏩ نقل الطلب إلى اليوم",
          action: () => moveOrder(order, true),
        });
      }
    }
    if (!items.length) return;
    setCtxMenu({ x, y, items });
  };

  // ─── Card context menu (right-click on a client card in a PAST day) ───
  const handleCardMenu = (e, client) => {
    // only past days offer "نقل البطاقة إلى اليوم"
    if (!isReadOnly) return;
    const list = grouped[client] || [];
    const movedCount = list.filter((o) => o.moved_to_date).length;
    const notMovedCount = list.length - movedCount;
    const items = [];
    if (notMovedCount > 0) {
      items.push({
        label: "⏩ نقل البطاقة كلها إلى اليوم",
        action: () => moveClientCard(client, false),
      });
    }
    if (movedCount > 0) {
      items.push({
        label: "↩️ إرجاع البطاقة (إلغاء النقل)",
        action: () => moveClientCard(client, true),
      });
    }
    if (!items.length) return;
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  };

  // ─── Codes dropdown (right-click on an order's archive file number) ───
  const handleCodesMenu = (e, hit) => {
    const all = hit?.all?.length
      ? hit.all
      : [{ file: hit?.file, date: hit?.date }];
    const items = [
      { header: true, label: `📁 ملفات هذا التصميم (${all.length})` },
    ];
    all.forEach((r, i) => {
      const isLatest = i === 0;
      items.push({
        label:
          `${isLatest ? "⭐" : "📋"} ${r.file || "—"}` +
          (r.date ? ` — ${fmtArchiveDate(r.date)}` : "") +
          (isLatest ? " (الأحدث)" : ""),
        action: () => copyFile(r.file),
      });
    });
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  };

  // ─── Session context menu (right-click on a past session in sidebar) ───
  const handleSessionMenu = (x, y, session) => {
    setCtxMenu({
      x,
      y,
      items: [
        { label: "⬇ تصدير Excel", action: () => handleExport(session) },
        {
          label: "🗑 حذف الملف",
          danger: true,
          action: () =>
            setConfirmItem({
              sessionId: session.id,
              isoDate: session.iso_date,
              message: `حذف ملف ${session.session_code} وجميع طلباته؟`,
            }),
        },
      ],
    });
  };

  // ─── User chip menu (account) ───
  const handleUserMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const items = [{ header: true, label: `👤 ${user.username}${user.isAdmin ? " — مدير" : ""}` }];
    if (user.isAdmin) {
      items.push({ label: "👥 المستخدمون", action: () => setUsersOpen(true) });
    }
    items.push({ label: "🔑 تغيير كلمة المرور", action: () => setPwOpen(true) });
    items.push({ label: "🚪 تسجيل الخروج", danger: true, action: logout });
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  };

  // ─── Card layout: load per-day saved order, sync with clients, persist ───
  useEffect(() => {
    const saved = loadSavedLayout(layoutDate);
    setColumns(saved || []);
    setLayoutFor(layoutDate);
  }, [layoutDate]);

  useEffect(() => {
    if (!orders.length) return; // don't touch the layout before orders load
    const clients = [...new Set(orders.map((o) => o.client_name))];
    setColumns((prev) => reconcileColumns(prev, clients, colCount));
  }, [orders, colCount]);

  useEffect(() => {
    if (layoutFor !== layoutDate || !columns.length) return;
    try {
      localStorage.setItem(LAYOUT_KEY(layoutDate), JSON.stringify(columns));
    } catch {
      /* ignore */
    }
  }, [columns, layoutFor, layoutDate]);

  // ─── Archive file codes for the current orders (exact design+code match) ───
  const orderKeysStr = [...new Set(orders.map((o) => orderKeyOf(o)))]
    .filter((k) => k && k.length >= 2)
    .sort()
    .join("\u0000");

  useEffect(() => {
    if (!orderKeysStr) {
      setArchiveHits({});
      return;
    }
    const keys = orderKeysStr.split("\u0000");
    let cancelled = false;
    const timer = setTimeout(async () => {
      const hits = {};
      /** normalize one match list: LATEST first + keep every file number */
      const collect = (rows) => {
        const sorted = sortArchiveRows(rows);
        return {
          file: sorted[0].storage_file, // the LATEST file number (shown on the order)
          date: sorted[0].order_date,
          count: sorted.length,
          all: sorted.map((r) => ({
            file: r.storage_file,
            date: r.order_date,
          })),
        };
      };
      // Preferred: one batch request (new backend — matches ignoring case)
      let batchOk = false;
      try {
        const res = await api.post("/archive/lookup", { keys });
        if (cancelled) return;
        if (res.data?.success && res.data.data) {
          batchOk = true;
          for (const [k, arr] of Object.entries(res.data.data)) {
            // normalize the key: chain words, karat marks, فضة and spaces
            // are stripped and case is ignored ("مريم مع سلسلة469" ==
            // "مريم469" == "رحلة750469" == "رحلة469" == "mayar001")
            if (Array.isArray(arr) && arr.length) hits[normKey(k)] = collect(arr);
          }
        }
      } catch {
        /* backend without /archive/lookup → fallback below */
      }
      if (cancelled) return;

      // Keys the batch could not fill — either the deployed backend is an
      // older one, or the name really is new to the archive. A per-key
      // search settles it: the RAW spelling is tried first, then the
      // CLEANER candidates (the frontend strips the spec words itself), so
      // "سارة مع سلسلة469" still finds the archived "سارة469" even when
      // the deployed backend doesn't ignore those words on its own.
      const missing = keys.filter((k) => !hits[normKey(k)]);
      if (batchOk && !missing.length) {
        setArchiveHits(hits);
        return;
      }
      // Fallback: exact search per key, through the candidate spellings
      try {
        const list = batchOk ? missing : keys;
        const tryKey = async (k) => {
          const nk = normKey(k);
          for (const q of archiveQueryCandidates(k)) {
            try {
              const res = await api.get("/archive/search", { params: { q } });
              const exact = (res.data?.data || []).filter(
                (row) => normKey(row.search_key) === nk
              );
              if (exact.length) return exact;
            } catch {
              /* try the next candidate spelling */
            }
          }
          return null;
        };
        const results = await Promise.all(list.map(tryKey));
        if (cancelled) return;
        results.forEach((rows, i) => {
          if (rows && rows.length) hits[normKey(list[i])] = collect(rows);
        });
        setArchiveHits(hits);
      } catch {
        /* silent */
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [orderKeysStr]);

  // ─── Filter ───
  const filtered = orders.filter((o) => {
    const matchSearch =
      !search ||
      o.client_name.includes(search) ||
      o.design.includes(search) ||
      o.code.includes(search);
    const matchRegion =
      filterRegion === "الكل" ||
      (filterRegion === "العاصمة" && isCapitalClient(o.client_name)) ||
      (filterRegion === "سطيف" && !isCapitalClient(o.client_name));
    return matchSearch && matchRegion;
  });

  const grouped = filtered.reduce((acc, o) => {
    if (!acc[o.client_name]) acc[o.client_name] = [];
    acc[o.client_name].push(o);
    return acc;
  }, {});
  groupedRef.current = grouped;

  // Cards in the user's saved order (columns flattened) — used for the count
  const flatVisible = columns.flatMap((col) => col.filter((c) => grouped[c]));

  const totalWeight = orders.reduce((s, o) => s + parseFloat(o.weight || 0), 0);
  const drawnTotal = orders.filter((o) => o.is_drawn).length;

  const viewingSession = viewingDate
    ? sessions.find((s) => s.iso_date === viewingDate)
    : todaySession;

  // ─── Auth gates: splash while checking the saved login, login page if out ───
  if (!authReady) {
    return (
      <div className="auth-splash">
        <span className="auth-splash-logo">
          <img src="/logo.png" alt="شعار تتبع الطلبات" />
        </span>
        <div className="spinner" />
      </div>
    );
  }
  if (!user) {
    return <LoginPage onLogin={(u) => { setUser(u); setLoading(true); }} />;
  }

  return (
    <div className="app">
      <Toast toasts={toasts} removeToast={removeToast} />
      {drag &&
        ReactDOM.createPortal(
          <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
            <span className="drag-ghost-avatar">{drag.client[0]}</span>
            <span className="drag-ghost-name">{drag.client}</span>
            <span className="drag-ghost-grip">⠿</span>
          </div>,
          document.body
        )}
      {ctxMenu && (
        <CtxMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}
      <ConfirmModal
        item={confirmItem}
        onConfirm={confirmItem?.sessionId ? deleteSession : deleteOrder}
        onCancel={() => setConfirmItem(null)}
      />
      {/* Mount the modal only while editing so it always opens with the
          order's real values (this was the edit bug). */}
      {editOrder && (
        <EditModal
          key={`edit-${editOrder.id}`}
          item={editOrder}
          onSave={handleEditSave}
          onCancel={() => setEditOrder(null)}
        />
      )}
      {archiveOpen && (
        <ArchiveModal
          onClose={() => setArchiveOpen(false)}
          addToast={addToast}
        />
      )}
      {usersOpen && user?.isAdmin && (
        <UsersModal
          onClose={() => setUsersOpen(false)}
          addToast={addToast}
        />
      )}
      {pwOpen && (
        <ChangePasswordModal
          onClose={() => setPwOpen(false)}
          addToast={addToast}
        />
      )}
      {tourOpen && user && <GuidedTour onClose={closeTour} />}

      {/* ── HEADER ── */}
      <header className="app-header">
        <button
          className="mobile-menu-btn"
          onClick={() => setSidebarOpen((v) => !v)}
          title="السجل"
        >
          ☰
        </button>
        <button
          className="theme-toggle-btn"
          onClick={toggleTheme}
          title={theme === "light" ? "الوضع الليلي" : "الوضع النهاري"}
        >
          {theme === "light" ? "🌙" : "☀️"}
        </button>
        <button
          className="theme-toggle-btn tour-help-btn"
          onClick={() => setTourOpen(true)}
          title="شرح استخدام الموقع"
        >
          ؟
        </button>
        <div className="header-brand">
          <span className="brand-icon">
            <img src="/logo.png" alt="شعار تتبع الطلبات" />
          </span>
          <div>
            <h1>تتبع الطلبات</h1>
            <span className="brand-sub">
              {new Date().toLocaleDateString("ar-DZ", {
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
                timeZone: GMT_TIMEZONE,
              })}
            </span>
          </div>
        </div>

        {!isReadOnly && (
          <div className="main-form-wrap">
            <form className="main-form" onSubmit={handleMainSubmit}>
              <input
                className="mf-input"
                placeholder="اسم العميل"
                value={mainForm.clientName}
                onChange={(e) =>
                  setMainForm({ ...mainForm, clientName: e.target.value })
                }
                required
              />
              <input
                className="mf-input mf-design"
                placeholder="التصميم (اختياري)"
                value={mainForm.designName}
                onChange={(e) =>
                  setMainForm({ ...mainForm, designName: e.target.value })
                }
              />
              <input
                className="mf-input mf-sm"
                placeholder="الكود"
                value={mainForm.code}
                onChange={(e) =>
                  setMainForm({ ...mainForm, code: e.target.value })
                }
              />
              <input
                className="mf-input mf-sm"
                type="number"
                step="0.01"
                min="0"
                placeholder="وزن"
                value={mainForm.weight}
                onChange={(e) =>
                  setMainForm({ ...mainForm, weight: e.target.value })
                }
              />
              <button type="submit" className="mf-btn">
                + إضافة
              </button>
            </form>
            <ArchiveHint
              design={mainForm.designName}
              code={mainForm.code}
              onCopy={copyFile}
            />
          </div>
        )}

        {isReadOnly && (
          <div className="readonly-banner">
            👁 عرض: {viewingSession?.session_code} — للقراءة فقط
          </div>
        )}

        <div className="header-end">
          <div className="stats-row">
            <div className="stat-pill">
              <span className="stat-val">{orders.length}</span>
              <span className="stat-lbl">طلب</span>
            </div>
            <div className="stat-pill stat-drawn">
              <span className="stat-val">●{drawnTotal}</span>
              <span className="stat-lbl">رسم</span>
            </div>
            <div className="stat-pill stat-weight">
              <span className="stat-val">{totalWeight.toFixed(1)}</span>
              <span className="stat-lbl">جرام</span>
            </div>
          </div>
          {/* logged-in user — click for account menu */}
          <button className="user-chip" onClick={handleUserMenu} title="حسابك">
            <UserAvatar name={user.username} className="user-chip-avatar" />
            <span
              className="user-chip-name"
              style={{ color: userColorOf(user.username).ink }}
            >
              {user.username}
            </span>
            {user.isAdmin && (
              <span className="user-chip-admin" title="مدير">
                ★
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Add Form */}
      {!isReadOnly && (
        <div className="mobile-add-bar">
          <form className="mobile-form" onSubmit={handleMainSubmit}>
            <div className="mobile-form-row">
              <input
                className="mf-input"
                placeholder="اسم العميل"
                value={mainForm.clientName}
                onChange={(e) =>
                  setMainForm({ ...mainForm, clientName: e.target.value })
                }
                required
              />
              <input
                className="mf-input mf-design"
                placeholder="التصميم"
                value={mainForm.designName}
                onChange={(e) =>
                  setMainForm({ ...mainForm, designName: e.target.value })
                }
              />
            </div>
            <div className="mobile-form-row">
              <input
                className="mf-input mf-sm"
                placeholder="الكود"
                value={mainForm.code}
                onChange={(e) =>
                  setMainForm({ ...mainForm, code: e.target.value })
                }
              />
              <input
                className="mf-input mf-sm"
                type="number"
                step="0.01"
                min="0"
                placeholder="وزن"
                value={mainForm.weight}
                onChange={(e) =>
                  setMainForm({ ...mainForm, weight: e.target.value })
                }
              />
              <button type="submit" className="mf-btn">
                +
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── BODY ── */}
      <div className="body-row">
        <Sidebar
          todaySession={todaySession}
          sessions={sessions}
          viewingDate={viewingDate || today}
          onSelectDate={handleSelectDate}
          onExport={handleExport}
          onSessionMenu={handleSessionMenu}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
        />
        <div className="main-content">
          <AppGlow />
          <div className="toolbar">
            <input
              className="search-input"
              placeholder="🔍 بحث..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="filter-btns">
              {["الكل", "سطيف", "العاصمة"].map((r) => (
                <button
                  key={r}
                  className={`filter-btn ${filterRegion === r ? "active" : ""} ${r === "العاصمة" ? "filter-btn-capital" : ""}`}
                  onClick={() => setFilterRegion(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            <ArchiveSearch />
            <button
              className="archive-open-btn"
              onClick={() => setArchiveOpen(true)}
              title="فتح الأرشيف الكامل"
            >
              📚 الأرشيف الكامل
            </button>
            <span className="client-count">
              {flatVisible.length} عميل
            </span>
          </div>
          <div className="cards-scroll">
            {loading ? (
              <div className="loading-state">
                <div className="spinner" />
                <span>جاري التحميل...</span>
              </div>
            ) : flatVisible.length === 0 ? (
              <div className="empty-state">
                <span className="empty-icon">📋</span>
                <p>{search ? "لا نتائج مطابقة" : "لا توجد طلبات"}</p>
              </div>
            ) : (
              <div className="cards-grid" ref={gridRef}>
                {columns.map((colArr, ci) => {
                  const visible = colArr.filter((c) => grouped[c]);
                  const noDrag = drag
                    ? colArr.filter((c) => c !== drag.client)
                    : colArr;
                  const isTargetCol = !!dropTarget && dropTarget.col === ci;
                  let indicatorPlaced = false;
                  return (
                    <div
                      key={ci}
                      className={`cards-column ${
                        isTargetCol ? "drop-target-col" : ""
                      }`}
                    >
                      {visible.map((c) => {
                        const showIndicator =
                          isTargetCol &&
                          !indicatorPlaced &&
                          c !== drag?.client &&
                          noDrag.indexOf(c) >= dropTarget.idx;
                        if (showIndicator) indicatorPlaced = true;
                        return (
                          <Fragment key={c}>
                            {showIndicator && (
                              <div className="drop-indicator" />
                            )}
                            <ClientCard
                              client={c}
                              list={grouped[c]}
                              quickForm={quickForm}
                              setQuickForm={setQuickForm}
                              onSubmit={handleQuickSubmit}
                              onToggle={toggleStatus}
                              onArchive={toggleArchive}
                              onMenu={handleOrderMenu}
                              onCardMenu={handleCardMenu}
                              onCodesMenu={handleCodesMenu}
                              readOnly={isReadOnly}
                              isCapital={isCapitalClient(c)}
                              filterRegion={filterRegion}
                              viewingDate={viewingDate}
                              today={today}
                              archiveHits={archiveHits}
                              onCopyFile={copyFile}
                              isDragOrigin={drag?.client === c}
                              startDrag={startDrag}
                            />
                          </Fragment>
                        );
                      })}
                      {isTargetCol && !indicatorPlaced && (
                        <div className="drop-indicator" />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
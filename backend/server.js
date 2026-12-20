import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first"); // avoid slow/hanging IPv6 lookups

import "dotenv/config";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createClient } from "@supabase/supabase-js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

// ─── Supabase client ──────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment (.env)",
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ═══════════════════════════════════════════════════════════════════════════
// AUTH — username + password login (users table in Supabase, bcrypt + JWT)
// Only the admin can create accounts; there is no self-registration.
// ═══════════════════════════════════════════════════════════════════════════
const JWT_SECRET =
  process.env.JWT_SECRET || "jewelry-tracker-jwt-secret-change-me";

/** Routes that work WITHOUT a token. */
const PUBLIC_API_PATHS = new Set(["/api/auth/login", "/api/health"]);

/** Sign a JWT for a user row. remember=true → 30 days, else 1 day. */
function signToken(user, remember) {
  const payload = {
    id: user.id,
    username: user.username,
    isAdmin: !!user.is_admin,
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: remember ? "30d" : "1d" });
}

/** Ensure the users table has the admin account (Maro). Runs on startup —
 *  creates Maro / Maro123 if no admin exists yet. */
async function ensureAdminUser() {
  try {
    const { data: existing, error: selErr } = await supabase
      .from("users")
      .select("id, username")
      .eq("is_admin", true)
      .limit(1)
      .maybeSingle();
    if (selErr) throw selErr;
    if (existing) return; // an admin already exists — nothing to do

    const hash = await bcrypt.hash("Maro123", 10);
    const { error: insErr } = await supabase.from("users").insert({
      username: "Maro",
      password_hash: hash,
      is_admin: true,
    });
    if (insErr) throw insErr;
    console.log("👑 Admin account created — username: Maro / password: Maro123");
  } catch (err) {
    console.error(
      "⚠️ Could not create the admin account. Make sure the `users` table " +
        "exists (run backend/supabase-migration-login.sql in Supabase).",
      err.message,
    );
  }
}

// ─── Auth middleware: every /api/* route (except public ones) needs a token ──
app.use((req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();
  if (PUBLIC_API_PATHS.has(req.path)) return next();

  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    return res
      .status(401)
      .json({ success: false, message: "يجب تسجيل الدخول أولاً" });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET); // { id, username, isAdmin }
    next();
  } catch {
    return res
      .status(401)
      .json({ success: false, message: "انتهت الجلسة — سجّل الدخول من جديد" });
  }
});

/** Admin-only guard (use inside admin routes). */
function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) {
    return res
      .status(403)
      .json({ success: false, message: "هذه العملية للمدير فقط" });
  }
  next();
}

// ─── POST /api/auth/login — username + password → { token, user } ───────────
app.post("/api/auth/login", async (req, res) => {
  const { username, password, remember } = req.body || {};
  if (!username || !password) {
    return res
      .status(400)
      .json({ success: false, message: "أدخل اسم المستخدم وكلمة المرور" });
  }
  try {
    const { data: user, error } = await supabase
      .from("users")
      .select("*")
      .eq("username", String(username).trim())
      .maybeSingle();
    if (error) throw error;

    // Same message for unknown user / wrong password (no account enumeration)
    const ok =
      user && (await bcrypt.compare(String(password), user.password_hash));
    if (!ok) {
      return res.status(401).json({
        success: false,
        message: "اسم المستخدم أو كلمة المرور غير صحيحة",
      });
    }

    res.json({
      success: true,
      token: signToken(user, !!remember),
      user: { id: user.id, username: user.username, isAdmin: !!user.is_admin },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: "تعذر تسجيل الدخول — تأكد من وجود جدول users في قاعدة البيانات",
    });
  }
});

// ─── GET /api/auth/me — validate the saved token (app start) ────────────────
app.get("/api/auth/me", (req, res) => {
  res.json({ success: true, user: req.user });
});

// ─── POST /api/auth/change-password — change OWN password ───────────────────
app.post("/api/auth/change-password", async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 4) {
    return res.status(400).json({
      success: false,
      message: "كلمة المرور الجديدة يجب أن تكون 4 أحرف على الأقل",
    });
  }
  try {
    const { data: user, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", req.user.id)
      .maybeSingle();
    if (error || !user)
      return res
        .status(404)
        .json({ success: false, message: "المستخدم غير موجود" });

    const ok = await bcrypt.compare(String(currentPassword || ""), user.password_hash);
    if (!ok) {
      return res
        .status(401)
        .json({ success: false, message: "كلمة المرور الحالية غير صحيحة" });
    }

    const hash = await bcrypt.hash(String(newPassword), 10);
    const { error: updErr } = await supabase
      .from("users")
      .update({ password_hash: hash })
      .eq("id", req.user.id);
    if (updErr) throw updErr;

    res.json({ success: true, message: "تم تغيير كلمة المرور ✅" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في تغيير كلمة المرور" });
  }
});

// ─── Admin: user management (list / create / update / delete) ───────────────
app.get("/api/auth/users", requireAdmin, async (_req, res) => {
  try {
    const { data: users, error } = await supabase
      .from("users")
      .select("id, username, is_admin, created_at")
      .order("id", { ascending: true });
    if (error) throw error;
    res.json({ success: true, data: users || [] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في جلب المستخدمين" });
  }
});

app.post("/api/auth/users", requireAdmin, async (req, res) => {
  const { username, password, isAdmin } = req.body || {};
  const uname = String(username || "").trim();
  if (!uname || String(password || "").length < 4) {
    return res.status(400).json({
      success: false,
      message: "اسم المستخدم وكلمة مرور (4 أحرف على الأقل) مطلوبان",
    });
  }
  try {
    const hash = await bcrypt.hash(String(password), 10);
    const { data: created, error } = await supabase
      .from("users")
      .insert({ username: uname, password_hash: hash, is_admin: !!isAdmin })
      .select("id, username, is_admin, created_at")
      .single();
    if (error) {
      if (String(error.code) === "23505") {
        return res
          .status(409)
          .json({ success: false, message: "اسم المستخدم مستخدم من قبل" });
      }
      throw error;
    }
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في إنشاء المستخدم" });
  }
});

/** PATCH /api/auth/users/:id — reset password and/or toggle admin. */
app.patch("/api/auth/users/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { password, isAdmin } = req.body || {};
  try {
    const updates = {};
    if (password !== undefined) {
      if (String(password).length < 4) {
        return res
          .status(400)
          .json({ success: false, message: "كلمة المرور قصيرة جداً" });
      }
      updates.password_hash = await bcrypt.hash(String(password), 10);
    }
    if (isAdmin !== undefined) updates.is_admin = !!isAdmin;

    if (!Object.keys(updates).length) {
      return res
        .status(400)
        .json({ success: false, message: "لا يوجد حقل للتحديث" });
    }

    // never let the last admin demote/delete themselves into a lockout
    if (isAdmin === false) {
      const { data: me } = await supabase
        .from("users")
        .select("id, is_admin")
        .eq("id", Number(id))
        .maybeSingle();
      const admins = await supabase
        .from("users")
        .select("id")
        .eq("is_admin", true);
      if ((admins.data || []).length <= 1 && me?.is_admin) {
        return res.status(400).json({
          success: false,
          message: "لا يمكن إزالة آخر مدير — يجب أن يبقى مدير واحد على الأقل",
        });
      }
    }

    const { data: updated, error } = await supabase
      .from("users")
      .update(updates)
      .eq("id", Number(id))
      .select("id, username, is_admin, created_at")
      .single();
    if (error) throw error;
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في التحديث" });
  }
});

app.delete("/api/auth/users/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    if (Number(id) === req.user.id) {
      return res
        .status(400)
        .json({ success: false, message: "لا يمكنك حذف حسابك الخاص" });
    }

    const { data: target } = await supabase
      .from("users")
      .select("id, is_admin")
      .eq("id", Number(id))
      .maybeSingle();
    if (!target) {
      return res
        .status(404)
        .json({ success: false, message: "المستخدم غير موجود" });
    }
    if (target.is_admin) {
      const { data: admins } = await supabase
        .from("users")
        .select("id")
        .eq("is_admin", true);
      if ((admins || []).length <= 1) {
        return res.status(400).json({
          success: false,
          message: "لا يمكن حذف آخر مدير",
        });
      }
    }

    const { error } = await supabase.from("users").delete().eq("id", Number(id));
    if (error) throw error;
    res.json({ success: true, message: "تم حذف المستخدم ✅" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في الحذف" });
  }
});

// ─── Helpers ──────────────────────────────────────────────────────────────────
function isoToDDMMYYYY(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}${m}${y}`;
}

function todayISO() {
  // The whole site runs on Greenwich Mean Time: "today", session numbering
  // and day boundaries all follow GMT/UTC, independent of the server's own
  // timezone. sv-SE formats as YYYY-MM-DD.
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Etc/GMT" });
}

// ─── Archive ordering: the number inside the file code is its true age ────────
// The HIGHER the number, the NEWER the file ("07122026.3200" → 3200). It is
// the source of truth — dates can be missing or unreliable in the imported
// archive, but the number never lies. Numberless codes ("أرشيف2024-قديم")
// count as the oldest. Date and updated_at only break ties.
function fileSeqOf(file) {
  const s = String(file || "").trim();
  const tail = s.includes(".")
    ? s.slice(s.lastIndexOf(".") + 1)
    : s;
  return /^\d+$/.test(tail) ? Number(tail) : null;
}

function cmpArchiveNewest(a, b) {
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
    if (!ad) return 1;
    if (!bd) return -1;
    return bd.localeCompare(ad);
  }
  return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
}

/** Escape LIKE wildcards (%, _, \) so user input is matched literally.
 *  Used with ilike filters, which match case-INSENSITIVELY in Postgres. */
const escLike = (s) => String(s).replace(/[\\%_]/g, (m) => "\\" + m);

// ─── Archive key normalization: spec-token-blind + space-blind + case-blind ──
// The archive key of an order is design+code, but the typed design may carry
// BADGE tokens that belong to the ORDER, not to the archived name:
//   • chain words  "سارة مع سلسلة 469"  is the design "سارة469"
//     (variants سلسلة/سلسة, rough خشينة/خشنة, optional leading مع)
//   • karat marks  "رحلة 750 469"       is the design "رحلة469"
//   • the metal    "نوارة فضة 469"      is the design "نوارة469"
// Spaces (مريم 469 == مريم469), letter case (Mayar001 == mayar001) and
// Arabic-Indic digits (٤٦٩ == 469) are folded away too. A karat at the END
// of the design glues to the code in the concatenated key ("رحلة750469"):
// the LEADING karat of a 4+ digit run is dropped so it still matches.
// Applied to BOTH sides (the request key and the stored search_key), so
// every twin spelling of the same design merges into one hit list.
const ARCHIVE_CHAIN_RE = /(?<![\u0621-\u064A])(?:مع\s*)?(?:سلسلة|سلسله|سلسة|سلسه)(?:\s*(?:خشينة|خشينه|خشنة|خشنه))?(?![\u0621-\u064A])/g;
const ARCHIVE_CHAIN_TEST = /(?<![\u0621-\u064A])(?:مع\s*)?(?:سلسلة|سلسله|سلسة|سلسه)(?:\s*(?:خشينة|خشينه|خشنة|خشنه))?(?![\u0621-\u064A])/; // no /g — safe .test()
const ARCHIVE_KARAT_RE = /(?<![\d.,\/])(?:999|916|925|900|875|833|750|24K|22K|21K|18K)(?![\d.,])/gi;
const ARCHIVE_KARAT_TEST = /(?<![\d.,\/])(?:999|916|925|900|875|833|750|24K|22K|21K|18K)(?![\d.,])/i;
const ARCHIVE_SILVER_RE = /(?<![\u0621-\u064A])(?:فضة|فضه)(?![\u0621-\u064A])/g;
const ARCHIVE_SILVER_TEST = /(?<![\u0621-\u064A])(?:فضة|فضه)(?![\u0621-\u064A])/;
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const archiveNormDigits = (s) =>
  String(s || "").replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
const ARCHIVE_KARAT3 = ["999", "916", "925", "900", "875", "833", "750"];
/** A digit run at the very END of the key that IS exactly a karat token is
 *  the order's CODE, not a karat mark — "سارة750" = design "سارة" + code
 *  "750" and must never collapse to "سارة" (codes like 999 / 950 / 925 are
 *  real). Karats in the middle ("رحلة 750 469") or glued to a longer code
 *  ("رحلة750469" — 750+469) are still stripped — as is a karat that
 *  FOLLOWS the code ("سارة مع سلسلة 469 750" → "سارة469"), because then
 *  other digits already sit before it. */
const ARCHIVE_TRAILING_CODE = /(?:^|[^\d])(?:999|916|925|900|875|833|750)$/;
/** "رحلة750469" → "رحلة 469": a karat at the end of the design glues to
 *  the code digits — strip the leading karat of a 4+ digit run (a bare
 *  3-digit code like 999 or 950 is never touched; letter karats like "18K"
 *  glued to digits get the same un-gluing). */
const archiveUnglueKarat = (s) =>
  s
    .replace(/\d{4,}/g, (run) => {
      const k = ARCHIVE_KARAT3.find((t) => run.startsWith(t));
      return k ? run.slice(k.length) : run;
    })
    .replace(/(?<!\d)(?:24K|22K|21K|18K)(?=\d)/gi, "");
const archiveKeyOf = (s) => {
  const t = archiveNormDigits(String(s || "")).replace(/\u0640/g, ""); // tatweel
  if (ARCHIVE_TRAILING_CODE.test(t) && !/\d/.test(t.slice(0, -3)))
    return (
      archiveUnglueKarat(
        t
          .slice(0, -3)
          .replace(ARCHIVE_CHAIN_RE, " ")
          .replace(ARCHIVE_KARAT_RE, " ")
          .replace(ARCHIVE_SILVER_RE, " ")
      )
        .replace(/[\s\-_،,]+/g, "")
        .toLowerCase() + t.slice(-3)
    );
  return archiveUnglueKarat(
    t
      .replace(ARCHIVE_CHAIN_RE, " ")
      .replace(ARCHIVE_KARAT_RE, " ")
      .replace(ARCHIVE_SILVER_RE, " ")
  )
    .replace(/[\s\-_،,]+/g, "")
    .toLowerCase();
};

async function getOrCreateSession(isoDate) {
  const { data: existing, error: selErr } = await supabase
    .from("sessions")
    .select("*")
    .eq("iso_date", isoDate)
    .maybeSingle();
  if (selErr) throw selErr;
  if (existing) return existing;

  const { data: last, error: lastErr } = await supabase
    .from("sessions")
    .select("sequence_num")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastErr) throw lastErr;

  const nextSeq = last ? last.sequence_num + 1 : 3199;
  const code = `${isoToDDMMYYYY(isoDate)}.${nextSeq}`;

  const { data: inserted, error: insErr } = await supabase
    .from("sessions")
    .insert({ session_code: code, iso_date: isoDate, sequence_num: nextSeq })
    .select()
    .single();

  if (insErr) {
    const { data: retry } = await supabase
      .from("sessions")
      .select("*")
      .eq("iso_date", isoDate)
      .maybeSingle();
    if (retry) return retry;
    throw insErr;
  }
  return inserted;
}

async function upsertArchiveKey(searchKey, storageFile, orderDate) {
  if (!searchKey) return;
  const { error } = await supabase.from("archive").upsert(
    {
      search_key: searchKey,
      storage_file: (storageFile || "").trim(),
      order_date: (orderDate || "").trim() || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "search_key,storage_file" },
  );
  if (error) throw error;
}

async function upsertArchive(design, code, sessionCode, orderDate) {
  const searchKey = `${(design || "").trim()}${(code || "").trim()}`.trim();
  await upsertArchiveKey(searchKey, sessionCode, orderDate);
}

async function pruneOldData() {
  // 30 days back, measured in GMT (toISOString is always UTC)
  const cutoffStr = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .split("T")[0];

  const { data: oldSessions, error: selErr } = await supabase
    .from("sessions")
    .select("iso_date")
    .lt("iso_date", cutoffStr);
  if (selErr) throw selErr;

  const oldDates = (oldSessions || []).map((s) => s.iso_date);
  if (oldDates.length) {
    const { error: delOrdersErr } = await supabase
      .from("orders")
      .delete()
      .in("order_date", oldDates);
    if (delOrdersErr) throw delOrdersErr;
  }

  const { error: delSessionsErr } = await supabase
    .from("sessions")
    .delete()
    .lt("iso_date", cutoffStr);
  if (delSessionsErr) throw delSessionsErr;
}

async function syncOrderArchive() {
  const { data: sessions, error: sessErr } = await supabase
    .from("sessions")
    .select("iso_date, session_code");
  if (sessErr) throw sessErr;

  for (const s of sessions || []) {
    const { data: rows, error: ordErr } = await supabase
      .from("orders")
      .select("design, code, is_archived")
      .eq("order_date", s.iso_date);
    if (ordErr) throw ordErr;

    const archivedKeys = new Set();
    const allKeys = new Set();
    for (const o of rows || []) {
      const k = `${(o.design || "").trim()}${(o.code || "").trim()}`.trim();
      if (!k) continue;
      allKeys.add(k);
      if (o.is_archived) archivedKeys.add(k);
    }

    for (const k of archivedKeys) {
      await upsertArchiveKey(k, s.session_code, s.iso_date);
    }

    for (const k of allKeys) {
      if (!archivedKeys.has(k)) {
        const { error: delErr } = await supabase
          .from("archive")
          .delete()
          .eq("search_key", k)
          .eq("storage_file", s.session_code);
        if (delErr) throw delErr;
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SESSIONS
// ═══════════════════════════════════════════════════════════════════════════

app.get("/api/sessions/today", async (_req, res) => {
  try {
    const session = await getOrCreateSession(todayISO());
    res.json({ success: true, data: session });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في جلب الجلسة" });
  }
});

app.get("/api/sessions", async (_req, res) => {
  try {
    const { data: sessions, error } = await supabase
      .from("sessions")
      .select("*")
      .order("id", { ascending: false })
      .limit(30);
    if (error) throw error;

    const withTotals = await Promise.all(
      (sessions || []).map(async (s) => {
        // count orders of this day's file (created on it OR moved into it)
        let ordRes = await supabase
          .from("orders")
          .select("weight")
          .or(`order_date.eq.${s.iso_date},moved_to_date.eq.${s.iso_date}`);
        if (ordRes.error) {
          ordRes = await supabase
            .from("orders")
            .select("weight")
            .eq("order_date", s.iso_date);
        }
        if (ordRes.error) throw ordRes.error;
        const orders = ordRes.data || [];
        const order_count = orders.length;
        const total_weight = orders.reduce(
          (sum, o) => sum + (Number(o.weight) || 0),
          0,
        );
        return { ...s, order_count, total_weight };
      }),
    );

    res.json({ success: true, data: withTotals });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في جلب السجلات" });
  }
});

/** DELETE /api/sessions/:id — delete a past session, its orders, and its archive entries */
app.delete("/api/sessions/:id", async (req, res) => {
  try {
    const { data: session, error: getErr } = await supabase
      .from("sessions")
      .select("*")
      .eq("id", req.params.id)
      .maybeSingle();
    if (getErr) throw getErr;
    if (!session)
      return res.status(404).json({ success: false, message: "الجلسة غير موجودة" });

    if (session.iso_date === todayISO())
      return res
        .status(400)
        .json({ success: false, message: "لا يمكن حذف ملف اليوم" });

    const { error: delOrdersErr } = await supabase
      .from("orders")
      .delete()
      .eq("order_date", session.iso_date);
    if (delOrdersErr) throw delOrdersErr;

    const { error: delArchiveErr } = await supabase
      .from("archive")
      .delete()
      .eq("storage_file", session.session_code);
    if (delArchiveErr) throw delArchiveErr;

    const { error: delSessionErr } = await supabase
      .from("sessions")
      .delete()
      .eq("id", req.params.id);
    if (delSessionErr) throw delSessionErr;

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في الحذف" });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ORDERS
// ═══════════════════════════════════════════════════════════════════════════

app.post("/api/orders", async (req, res) => {
  const { clientName, designName, code, weight } = req.body;
  if (!clientName)
    return res
      .status(400)
      .json({ success: false, message: "اسم العميل مطلوب ❌" });
  try {
    const today = todayISO();
    await getOrCreateSession(today);

    const { data: inserted, error } = await supabase
      .from("orders")
      .insert({
        client_name: clientName.trim(),
        design: (designName || "").trim(),
        code: (code || "").trim(),
        weight: weight ? parseFloat(weight) : 0,
        // who wrote the order = the logged-in user (from the token)
        creator: (req.user?.username || "مارو").trim(),
        order_date: today,
      })
      .select()
      .single();
    if (error) throw error;

    res.status(201).json({
      success: true,
      id: inserted.id,
      message: "تم حفظ الطلب ✅",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في الحفظ ❌" });
  }
});

app.get("/api/orders", async (req, res) => {
  try {
    const targetDate = req.query.date || todayISO();
    // Orders of this day's file = created on it (order_date) OR moved into it
    // (moved_to_date — "نقلها الى اليوم"). Falls back to the old query if the
    // moved_to_date column does not exist yet (DB not migrated).
    let result = await supabase
      .from("orders")
      .select("*")
      .or(`order_date.eq.${targetDate},moved_to_date.eq.${targetDate}`)
      .order("created_at", { ascending: true });
    if (result.error) {
      result = await supabase
        .from("orders")
        .select("*")
        .eq("order_date", targetDate)
        .order("created_at", { ascending: true });
    }
    if (result.error) throw result.error;
    const orders = result.data || [];
    res.json({ success: true, count: orders.length, data: orders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "فشل جلب البيانات ❌" });
  }
});

/** PATCH /api/orders/:id/move — "نقلها الى اليوم"
 *  Body: { moveTo: "today" } → the order ALSO belongs to today's file
 *        { moveTo: null }    → undo (back to its original day only)
 *  The order is NEVER removed from its original day — it just gets marked. */
app.patch("/api/orders/:id/move", async (req, res) => {
  const { id } = req.params;
  const moveTo = req.body?.moveTo;
  try {
    const { data: order, error: getErr } = await supabase
      .from("orders")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (getErr) throw getErr;
    if (!order)
      return res
        .status(404)
        .json({ success: false, message: "الطلب غير موجود" });

    const { data: updated, error } = await supabase
      .from("orders")
      .update({ moved_to_date: moveTo ? todayISO() : null })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في النقل ❌" });
  }
});

/** POST /api/orders/move-client — move a WHOLE client card to today
 *  Body: { clientName, fromDate, undo }
 *  undo=false → all not-yet-moved orders of this client (from that day) are
 *               marked as moved to today
 *  undo=true  → all moved orders of this client (from that day) are returned
 *               to their original day only */
app.post("/api/orders/move-client", async (req, res) => {
  const { clientName, fromDate, undo } = req.body || {};
  if (!clientName || !fromDate)
    return res
      .status(400)
      .json({ success: false, message: "بيانات ناقصة ❌" });
  try {
    const today = todayISO();
    let query = supabase
      .from("orders")
      .update({ moved_to_date: undo ? null : today })
      .eq("client_name", clientName)
      .eq("order_date", fromDate);
    if (undo) {
      query = query.not("moved_to_date", "is", null);
    } else {
      // move everything not already sitting in today's file (nulls + stale moves)
      query = query.or(`moved_to_date.is.null,moved_to_date.lt.${today}`);
    }
    const { data: updated, error } = await query.select("id");
    if (error) throw error;

    res.json({ success: true, count: (updated || []).length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في نقل البطاقة ❌" });
  }
});

/** PATCH /api/orders/:id/status — toggle boolean fields */
app.patch("/api/orders/:id/status", async (req, res) => {
  const { id } = req.params;
  const ALLOWED = ["is_drawn", "is_weighed", "is_cut_sent"];
  const updates = Object.fromEntries(
    Object.entries(req.body).filter(
      ([field, value]) => ALLOWED.includes(field) && value !== undefined,
    ),
  );
  if (!Object.keys(updates).length)
    return res
      .status(400)
      .json({ success: false, message: "لا يوجد حقل للتحديث" });
  try {
    const { data: updated, error } = await supabase
      .from("orders")
      .update(updates)
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في التحديث ❌" });
  }
});

/** PATCH /api/orders/:id/archive — add/remove this order from the archive */
app.patch("/api/orders/:id/archive", async (req, res) => {
  const { id } = req.params;
  const archived = req.body.archived ? 1 : 0;
  try {
    const { data: order, error: getErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (getErr) throw getErr;
    if (!order)
      return res
        .status(404)
        .json({ success: false, message: "الطلب غير موجود" });

    const session = await getOrCreateSession(order.order_date);

    const { error: updErr } = await supabase
      .from("orders")
      .update({ is_archived: archived })
      .eq("id", id);
    if (updErr) throw updErr;

    const key =
      `${(order.design || "").trim()}${(order.code || "").trim()}`.trim();

    if (archived) {
      await upsertArchive(
        order.design,
        order.code,
        session.session_code,
        order.order_date,
      );
    } else {
      const { data: others, error: othErr } = await supabase
        .from("orders")
        .select("design, code")
        .eq("is_archived", 1)
        .eq("order_date", order.order_date)
        .neq("id", id);
      if (othErr) throw othErr;

      const stillNeeded = (others || []).some(
        (o) =>
          `${(o.design || "").trim()}${(o.code || "").trim()}`.trim() === key,
      );
      if (key && !stillNeeded) {
        const { error: delErr } = await supabase
          .from("archive")
          .delete()
          .eq("search_key", key)
          .eq("storage_file", session.session_code);
        if (delErr) throw delErr;
      }
    }

    const { data: updated, error: finErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .single();
    if (finErr) throw finErr;

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في الأرشفة ❌" });
  }
});

/** PATCH /api/orders/:id/edit — edit order content fields
 *  Only the fields actually sent are updated (so partial edits never wipe
 *  client_name / other columns). */
app.patch("/api/orders/:id/edit", async (req, res) => {
  const { id } = req.params;
  const { design, code, weight, client_name, creator } = req.body;

  try {
    const { data: existing, error: getErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (getErr) throw getErr;
    if (!existing)
      return res
        .status(404)
        .json({ success: false, message: "الطلب غير موجود" });

    const updates = {};
    if (design !== undefined) updates.design = String(design ?? "").trim();
    if (code !== undefined) updates.code = String(code ?? "").trim();
    if (weight !== undefined)
      updates.weight = weight === "" || weight === null ? 0 : parseFloat(weight) || 0;
    if (client_name !== undefined && String(client_name ?? "").trim())
      updates.client_name = String(client_name).trim();
    if (creator !== undefined && String(creator ?? "").trim())
      updates.creator = String(creator).trim();

    if (!Object.keys(updates).length)
      return res
        .status(400)
        .json({ success: false, message: "لا يوجد حقل للتحديث" });

    const { error: updErr } = await supabase
      .from("orders")
      .update(updates)
      .eq("id", id);
    if (updErr) throw updErr;

    const { data: updated, error: upErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", id)
      .single();
    if (upErr) throw upErr;

    const session = await getOrCreateSession(updated.order_date);

    if (existing.is_archived === 1) {
      const oldKey =
        `${(existing.design || "").trim()}${(existing.code || "").trim()}`.trim();

      const { data: others, error: othErr } = await supabase
        .from("orders")
        .select("design, code")
        .eq("is_archived", 1)
        .eq("order_date", updated.order_date)
        .neq("id", id);
      if (othErr) throw othErr;

      const stillNeeded = (others || []).some(
        (o) =>
          `${(o.design || "").trim()}${(o.code || "").trim()}`.trim() === oldKey,
      );
      if (oldKey && !stillNeeded) {
        const { error: delErr } = await supabase
          .from("archive")
          .delete()
          .eq("search_key", oldKey)
          .eq("storage_file", session.session_code);
        if (delErr) throw delErr;
      }
      await upsertArchive(
        updated.design,
        updated.code,
        session.session_code,
        updated.order_date,
      );
    }

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في التعديل ❌" });
  }
});

app.delete("/api/orders/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const { data: exists, error: getErr } = await supabase
      .from("orders")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (getErr) throw getErr;
    if (!exists)
      return res
        .status(404)
        .json({ success: false, message: "الطلب غير موجود" });

    const { error: delErr } = await supabase
      .from("orders")
      .delete()
      .eq("id", id);
    if (delErr) throw delErr;

    res.json({ success: true, message: "تم الحذف ✅" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في الحذف ❌" });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// ARCHIVE
// ═══════════════════════════════════════════════════════════════════════════

app.get("/api/archive/search", async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.json({ success: true, mode: "empty", data: [] });
  try {
    // exact match IGNORING CASE: Mayar001 finds mayar001 / MAYAR001
    const { data: exactRows, error: exErr } = await supabase
      .from("archive")
      .select("*")
      .ilike("search_key", escLike(q))
      .order("order_date", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false, nullsFirst: false });
    if (exErr) throw exErr;

    if (exactRows?.length) {
      // newest first: the file-code number decides (higher = newer)
      exactRows.sort(cmpArchiveNewest);
      return res.json({ success: true, mode: "list", data: exactRows });
    }

    // exact match ignoring CHAIN WORDS, KARAT MARKS, فضة, SPACES, ARABIC
    // DIGITS and case — reached only when the plain ilike found nothing:
    // "سارة مع سلسلة 469" must still find the archived "سارة469" (and
    // "رحلة 750 469" / "نوارة فضة 469" find "رحلة469" / "نوارة469"). One
    // scan over the archive, both sides normalized identically. Skipped
    // when the query is already clean — then norm matching ≡ ilike.
    const nq = archiveNormDigits(q);
    if (
      /\s/.test(nq) ||
      /[\u0640\-_،,]/.test(nq) ||
      ARCHIVE_CHAIN_TEST.test(nq) ||
      ARCHIVE_KARAT_TEST.test(nq) ||
      ARCHIVE_SILVER_TEST.test(nq) ||
      /[٠-٩]/.test(q)
    ) {
      const { data: normRows, error: normErr } = await supabase
        .from("archive")
        .select("*");
      if (normErr) throw normErr;
      const normHits = (normRows || []).filter(
        (r) => archiveKeyOf(r.search_key) === archiveKeyOf(q)
      );
      if (normHits.length) {
        normHits.sort(cmpArchiveNewest);
        return res.json({ success: true, mode: "list", data: normHits });
      }
    }

    const { data: prefixRows, error: preErr } = await supabase
      .from("archive")
      .select("*")
      .ilike("search_key", `${q}%`)
      .order("order_date", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false, nullsFirst: false })
      .limit(50);
    if (preErr) throw preErr;

    let rows = prefixRows || [];
    if (rows.length < 50) {
      const { data: containsRows, error: conErr } = await supabase
        .from("archive")
        .select("*")
        .ilike("search_key", `%${q}%`)
        .not("search_key", "ilike", `${q}%`)
        .order("order_date", { ascending: false, nullsFirst: false })
        .order("updated_at", { ascending: false, nullsFirst: false })
        .limit(50 - rows.length);
      if (conErr) throw conErr;
      rows = [...rows, ...(containsRows || [])];
    }

    // newest first: the file-code number decides (higher = newer)
    rows.sort(cmpArchiveNewest);
    res.json({ success: true, mode: "list", data: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في البحث ❌" });
  }
});

/** POST /api/archive/lookup — batch exact-match lookup
 *  Body: { keys: ["design+code", ...] }
 *  Returns: { "design+code": [{ storage_file, order_date }, ...] } keyed by
 *  the SAME key the client sent — the match itself ignores chain words
 *  (سلسلة/سلسة + خشينة/خشنة + مع), karat marks (750/916/… + 24K-style),
 *  فضة, spaces, Arabic-Indic digits AND case, so a design typed "مريم مع
 *  سلسلة469" or "رحلة750469" still finds the archived "مريم469" / "رحلة469",
 *  and twin spellings of one design merge into a single hit list.
 *  Used to show the archive file number next to matching orders. */
app.post("/api/archive/lookup", async (req, res) => {
  const keys = Array.isArray(req.body?.keys)
    ? req.body.keys.map((k) => String(k || "").trim()).filter(Boolean)
    : [];
  if (!keys.length) return res.json({ success: true, data: {} });
  try {
    const map = {};
    const push = (k, r) => {
      if (!map[k]) map[k] = [];
      map[k].push({
        storage_file: r.storage_file,
        order_date: r.order_date,
        updated_at: r.updated_at,
      });
    };

    // ONE scan: every stored row is matched against every request key with
    // the same normalization the frontend uses — chain words, karat marks,
    // فضة, spaces, Arabic-Indic digits and letter case are all ignored, so
    // "مريم مع سلسلة469" finds the archived "مريم469", "رحلة750469" finds
    // "رحلة469", and every twin spelling of a design merges into one list.
    const wanted = new Map(); // archiveKeyOf(requestKey) → [requestKey, ...]
    for (const k of keys) {
      const nk = archiveKeyOf(k);
      if (!nk) continue;
      if (!wanted.has(nk)) wanted.set(nk, []);
      wanted.get(nk).push(k);
    }
    const { data: rows, error } = await supabase
      .from("archive")
      .select("search_key, storage_file, order_date, updated_at");
    if (error) throw error;
    for (const r of rows || []) {
      const hits = wanted.get(archiveKeyOf(r.search_key));
      if (hits) for (const k of hits) push(k, r);
    }

    // newest first per key: the file-code number decides (higher = newer)
    for (const k of Object.keys(map)) {
      map[k].sort(cmpArchiveNewest);
      if (!map[k].length) delete map[k];
    }
    res.json({ success: true, data: map });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في البحث ❌" });
  }
});

app.get("/api/archive/all", async (req, res) => {
  const q = (req.query.q || "").trim();
  const fetchAll = req.query.all === "1";
  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 1000);
  const offset = parseInt(req.query.offset, 10) || 0;
  try {
    let query = supabase.from("archive").select("*", { count: "exact" });

    if (q) {
      query = query.or(`search_key.ilike.%${q}%,storage_file.ilike.%${q}%`);
    }

    query = query
      .order("order_date", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false, nullsFirst: false });

    if (!fetchAll) {
      query = query.range(offset, offset + limit - 1);
    }

    const { data: rows, count, error } = await query;
    if (error) throw error;

    // newest first: the file-code number decides (higher = newer)
    (rows || []).sort(cmpArchiveNewest);

    res.json({
      success: true,
      total: count,
      count: rows.length,
      offset,
      limit,
      data: rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ في جلب الأرشيف ❌" });
  }
});

app.post(
  "/api/archive/import",
  async (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows))
      return res
        .status(400)
        .json({ success: false, message: "صيغة غير صالحة" });
    try {
      const payload = rows
        .filter((r) => r.search_key)
        .map((r) => ({
          search_key: String(r.search_key).trim(),
          storage_file: String(r.storage_file || "").trim(),
          order_date: String(r.order_date || "").trim() || null,
          updated_at: new Date().toISOString(),
        }));

      const CHUNK_SIZE = 500;
      for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
        const chunk = payload.slice(i, i + CHUNK_SIZE);
        const { error } = await supabase
          .from("archive")
          .upsert(chunk, { onConflict: "search_key,storage_file" });
        if (error) throw error;
      }

      const { count, error: countErr } = await supabase
        .from("archive")
        .select("*", { count: "exact", head: true });
      if (countErr) throw countErr;

      res.json({ success: true, imported: rows.length, total: count });
    } catch (err) {
      console.error(err);
      res.status(500).json({ success: false, message: "خطأ في الاستيراد ❌" });
    }
  },
);

app.get("/api/archive/count", async (_req, res) => {
  try {
    const { count, error } = await supabase
      .from("archive")
      .select("*", { count: "exact", head: true });
    if (error) throw error;
    res.json({ success: true, count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "خطأ" });
  }
});

// ─── Health (public — no auth, used for diagnostics) ─────────────────────────
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.get("/", (_req, res) => res.send("API is running 🚀"));

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;

(async () => {
  try {
    await ensureAdminUser(); // creates Maro / Maro123 if no admin exists
    await pruneOldData();
    await syncOrderArchive();
  } catch (err) {
    console.error("⚠️ Startup maintenance tasks failed:", err);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🟢 Backend running on port ${PORT}`);
  });
})();
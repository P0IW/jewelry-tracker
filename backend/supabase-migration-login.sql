-- ═══════════════════════════════════════════════════════════════════════════
-- LOGIN MIGRATION — run ONCE in the Supabase SQL Editor (SQL Editor → New query)
-- Adds the `users` table for username + password login.
-- After this, the backend creates the admin account (Maro / Maro123)
-- automatically on startup.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Users table (app login — separate from Supabase Auth)
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,          -- bcrypt hash, never the raw password
  is_admin      BOOLEAN DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Safety for databases created from an older setup file: make sure
--    orders.creator exists (it stores WHO wrote each order).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS creator TEXT NOT NULL DEFAULT 'مارو';

-- 3. Auth is enforced by the Express backend (service role key),
--    so the table itself can stay open to the service role only.
ALTER TABLE users DISABLE ROW LEVEL SECURITY;

# PennyWise Pro — Supabase & Zero-Cost Backend Setup Guide

This application follows a strict zero-cost architecture:
- **Database & Auth & Storage & Edge Functions**: Supabase Free Tier
- **AI Extraction & Tax Assistant**: Gemini API Free Tier (`gemini-4-hydrogen`)
- **Transactional Emails**: Resend Free Tier

## 1. Create a Free Supabase Project
1. Sign in at [supabase.com](https://supabase.com) and create a new Free Tier project (select a Canadian or North American region such as `ca-central-1`).
2. Copy **Project URL** and **anon public key** from **Project Settings -> API**.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your `.env` file (or deployment environment). Never expose the `service_role` key in frontend code.

## 2. Run Database Schema & RLS Migration
1. Open the **SQL Editor** in your Supabase Dashboard.
2. Paste and execute the contents of `supabase/migrations/202611190001_initial_schema.sql`.
3. Verify that all 9 tables have Row Level Security enabled and that the private storage bucket `financial-documents` exists under **Storage**.

## 3. Securely Assign a Tax Administrator Role
Public registration strictly creates `client` accounts via database trigger. To promote an authorized Tax Administrator and assign a client:

```sql
-- 1. Promote an existing registered user to Tax Administrator (run in Supabase SQL Editor as postgres)
update public.profiles
set role = 'admin'
where email = 'admin@yourfirm.ca';

-- 2. Assign a client to that administrator
insert into public.client_admin_assignments (client_id, admin_id)
values (
  (select id from public.profiles where email = 'client@example.ca'),
  (select id from public.profiles where email = 'admin@yourfirm.ca')
);
```

## 4. Deploy Supabase Edge Functions
Install the Supabase CLI (`npm i -g supabase`), link your project, set secrets, and deploy:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF

# Configure server-side secrets (never stored in frontend)
supabase secrets set GEMINI_API_KEY="YOUR_GEMINI_FREE_TIER_KEY"
supabase secrets set RESEND_API_KEY="re_YOUR_RESEND_FREE_TIER_KEY"
supabase secrets set RESEND_FROM_EMAIL="PennyWise Pro <onboarding@resend.dev>"

# Deploy all three Edge Functions
supabase functions deploy extract-document
supabase functions deploy tax-assistant
supabase functions deploy send-notification-email
```

## 5. Free-Tier Operational Notes
- **Supabase Free Tier**: 500 MB PostgreSQL database, 1 GB Private Storage, 50,000 monthly active auth users, 500K Edge Function invocations/month.
- **Resend Free Tier**: Up to 3,000 emails/month (100/day). Without a verified custom domain, Resend restricts test emails to your verified account email via `onboarding@resend.dev`.
- **Gemini Free Tier**: Rate-limited per minute/day; suitable for academic and prototype document extraction and tax literacy Q&A.

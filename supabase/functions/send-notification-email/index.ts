// Supabase Edge Function: send-notification-email
// Deploy: supabase functions deploy send-notification-email
// Required secrets: GMAIL_USER, GMAIL_APP_PASSWORD, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// Optional: APP_URL (defaults to the published app)
//
// Delivery: Gmail SMTP over implicit TLS (port 465; Supabase blocks outbound 25/587).
// Security: recipients are always resolved server-side; the browser never supplies an
// address. Emails never contain financial figures or inquiry/reply text — they only
// say that something is waiting in the portal.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type AdminClientEventType =
  | 'appointment_confirmed'
  | 'appointment_changed'
  | 'missing_document_request';

type InquiryEventType = 'client_inquiry' | 'inquiry_answered';

type NotificationEventType =
  | AdminClientEventType
  | InquiryEventType
  | 'appointment_updated'
  | 'advisor_assigned';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APP_URL = Deno.env.get('APP_URL') || 'https://pennywise-pro-canada.ai.studio';

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeEmailSubject(value: string, fallback: string): string {
  const cleaned = value.replace(/[\r\n]+/g, ' ').trim().slice(0, 180);
  return cleaned || fallback;
}

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

// Demo/test accounts. Some demo accounts use made-up addresses on real domains
// (e.g. jessica@gmail.com) that belong to strangers — never email those.
const DEMO_ADDRESSES = new Set(['jessica@gmail.com', 'john.doe@gmail.com', 'sam@gmail.com']);

function isTestAddress(email: string): boolean {
  const e = email.trim().toLowerCase();
  return /@(test\.ca|example\.(com|ca|org))$/.test(e) || DEMO_ADDRESSES.has(e);
}

// ---------------------------------------------------------------------------
// Bilingual email content + shared layout (table-based, inline styles only)
// ---------------------------------------------------------------------------
interface LangBlock {
  title: string;
  lines: string[]; // already-escaped HTML fragments
  button: string;
}

interface EmailContent {
  subject: string;
  en: LangBlock;
  fr: LangBlock;
  details?: { en: string; fr: string }[]; // label/value rows, already escaped
}

function section(block: LangBlock, lang: 'en' | 'fr', topPad: number): string {
  const paras = block.lines
    .map((l) => `<p style="margin:0 0 14px 0;font-size:15px;line-height:23px;">${l}</p>`)
    .join('');
  return `<tr><td lang="${lang}" style="padding:${topPad}px 32px 20px 32px;">
    <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;color:#1f2a24;">${block.title}</h1>
    ${paras}
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="border-radius:8px;background:#1f3d33;"><a href="${APP_URL}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">${block.button}</a></td>
    </tr></table>
  </td></tr>`;
}

function detailsBox(rows: string[]): string {
  if (!rows.length) return '';
  return `<div style="background:#f7f5ef;border:1px solid #ece8de;border-radius:8px;padding:12px 14px;margin:0 0 16px 0;font-size:14px;line-height:22px;">${rows.join('<br>')}</div>`;
}

function renderEmail(c: EmailContent): { html: string; text: string } {
  const enRows = (c.details ?? []).map((d) => d.en);
  const frRows = (c.details ?? []).map((d) => d.fr);
  const en = { ...c.en, lines: [...c.en.lines, detailsBox(enRows)].filter(Boolean) };
  const fr = { ...c.fr, lines: [...c.fr.lines, detailsBox(frRows)].filter(Boolean) };
  const html = `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#f4f1ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ea;padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2a24;">
  <tr><td style="padding:28px 32px 8px 32px;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:36px;height:36px;border-radius:18px;background:#1f3d33;color:#ffffff;font-weight:700;font-size:18px;text-align:center;vertical-align:middle;">P</td>
      <td style="padding-left:10px;font-size:17px;font-weight:600;color:#1f3d33;">PennyWise Pro</td>
    </tr></table>
  </td></tr>
  ${section(en, 'en', 16)}
  <tr><td style="padding:0 32px;"><div style="border-top:1px solid #ece8de;"></div></td></tr>
  ${section(fr, 'fr', 20)}
  <tr><td style="padding:20px 32px 28px 32px;border-top:1px solid #ece8de;font-size:12px;line-height:18px;color:#8a8f88;">
    For your privacy, financial details are never included in emails. Sign in to view them.<br>
    Par souci de confidentialit&eacute;, aucun renseignement financier n'est inclus dans les courriels.<br><br>
    PennyWise Pro &middot; General information, not tax advice &middot; Renseignements g&eacute;n&eacute;raux, pas des conseils fiscaux.
  </td></tr>
</table></td></tr></table></body></html>`;

  const strip = (s: string) =>
    s.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&[a-z]+;/g, (m) => ({
        '&eacute;': 'é', '&egrave;': 'è', '&ecirc;': 'ê', '&agrave;': 'à', '&ccedil;': 'ç', '&middot;': '·', '&mdash;': '—',
      } as Record<string, string>)[m] ?? m);
  const textBlock = (b: LangBlock, rows: string[]) =>
    [strip(b.title), '', ...b.lines.map(strip), ...rows.map(strip), '', `${strip(b.button)}: ${APP_URL}`].join('\n');
  const text = `${textBlock(c.en, enRows)}\n\n----------\n\n${textBlock(c.fr, frRows)}\n`;
  return { html, text };
}

// ---------------------------------------------------------------------------
// Date / status formatting for appointment emails
// ---------------------------------------------------------------------------
function formatApptDate(date: string, lang: 'en' | 'fr'): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return escapeHtml(date);
  return escapeHtml(
    new Intl.DateTimeFormat(lang === 'fr' ? 'fr-CA' : 'en-CA', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
    }).format(d),
  );
}

function formatApptTime(time: string, lang: 'en' | 'fr'): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!m) return escapeHtml(time || '');
  const h = Number(m[1]);
  const min = m[2];
  if (lang === 'fr') return `${h}&nbsp;h&nbsp;${min}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min}&nbsp;${h < 12 ? 'AM' : 'PM'}`;
}

const STATUS_TEXT: Record<string, { en: string; fr: string }> = {
  Pending: { en: 'Requested', fr: 'Demand&eacute;' },
  Confirmed: { en: 'Confirmed', fr: 'Confirm&eacute;' },
  Rescheduled: { en: 'Rescheduled', fr: 'Report&eacute;' },
  Cancelled: { en: 'Cancelled', fr: 'Annul&eacute;' },
};

// ---------------------------------------------------------------------------
// Gmail SMTP delivery
// ---------------------------------------------------------------------------
async function sendMail(to: string, content: EmailContent) {
  const user = Deno.env.get('GMAIL_USER');
  const pass = Deno.env.get('GMAIL_APP_PASSWORD');
  if (!user || !pass) return { configured: false as const };
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
  });
  const { html, text } = renderEmail(content);
  const info = await transporter.sendMail({
    from: `"PennyWise Pro" <${user}>`,
    to,
    subject: sanitizeEmailSubject(content.subject, 'PennyWise Pro'),
    html,
    text,
  });
  return { configured: true as const, id: String(info.messageId || '') };
}

type Outcome = { configured: boolean; delivered: boolean; emailStatus: 'sent' | 'not_configured' | 'failed' | 'skipped' };

async function deliver(to: string, content: EmailContent): Promise<Outcome> {
  if (isTestAddress(to)) {
    console.log('[send-notification-email] skipped test address');
    return { configured: true, delivered: false, emailStatus: 'skipped' };
  }
  try {
    const r = await sendMail(to, content);
    if (!r.configured) return { configured: false, delivered: false, emailStatus: 'not_configured' };
    return { configured: true, delivered: true, emailStatus: 'sent' };
  } catch (err) {
    console.error('[send-notification-email] SMTP error:', err instanceof Error ? err.message : err);
    return { configured: true, delivered: false, emailStatus: 'failed' };
  }
}

function outcomeResponse(o: Outcome): Response {
  const message =
    o.emailStatus === 'sent' ? 'Notification email sent.'
    : o.emailStatus === 'skipped' ? 'Test address — email skipped.'
    : o.emailStatus === 'not_configured' ? 'Email delivery is not configured (GMAIL_USER / GMAIL_APP_PASSWORD).'
    : 'Email delivery failed. Please try again later.';
  return jsonResponse({ ...o, message }, o.emailStatus === 'failed' ? 502 : 200);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header.' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return jsonResponse(
        { configured: false, delivered: false, emailStatus: 'failed', error: 'Supabase environment secrets are incomplete on the Edge Function.' },
        500,
      );
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized session.' }, 401);
    }

    const rawBody = (await req.json()) as Record<string, unknown> | null;
    if (!rawBody || typeof rawBody !== 'object') {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }

    // Security policy: NEVER trust or accept recipient email addresses from the browser
    if ('recipientEmail' in rawBody && rawBody.recipientEmail !== undefined && rawBody.recipientEmail !== null) {
      return jsonResponse(
        { error: 'Recipient email addresses cannot be supplied by the browser; recipients are resolved server-side.' },
        400,
      );
    }

    const eventType = rawBody.eventType as NotificationEventType | undefined;
    const validEvents: NotificationEventType[] = [
      'client_inquiry', 'inquiry_answered',
      'appointment_confirmed', 'appointment_changed', 'missing_document_request',
      'appointment_updated', 'advisor_assigned',
    ];
    if (!eventType || !validEvents.includes(eventType)) {
      return jsonResponse({ error: 'Invalid or unsupported notification eventType.' }, 400);
    }

    const serviceClient = createClient(supabaseUrl, supabaseServiceRoleKey);

    const { data: callerProfile, error: callerProfileErr } = await serviceClient
      .from('profiles')
      .select('id, role, full_name')
      .eq('id', user.id)
      .single();
    if (callerProfileErr || !callerProfile) {
      return jsonResponse({ error: 'Caller profile not found.' }, 403);
    }

    const getProfile = async (id: string) => {
      const { data } = await serviceClient
        .from('profiles')
        .select('id, email, full_name, role')
        .eq('id', id)
        .maybeSingle();
      return data as { id: string; email: string | null; full_name: string | null; role: string } | null;
    };
    const nameOf = (p: { full_name: string | null } | null, fallback: string) =>
      escapeHtml((p?.full_name || '').trim() || fallback);
    const unresolved = (what: string) =>
      jsonResponse({ configured: true, delivered: false, emailStatus: 'failed', message: `${what} email address could not be resolved.` }, 422);

    // =========================================================================
    // 1. Inquiry events (accept ONLY inquiryId; verify via caller's RLS session)
    // =========================================================================
    if (eventType === 'client_inquiry' || eventType === 'inquiry_answered') {
      const inquiryId = rawBody.inquiryId;
      if (!isValidUuid(inquiryId)) {
        return jsonResponse({ error: 'A valid inquiryId is required.' }, 400);
      }
      const { data: inquiry, error: inquiryErr } = await userClient
        .from('client_inquiries')
        .select('id, client_id, admin_id, subject')
        .eq('id', inquiryId.trim())
        .maybeSingle();
      if (inquiryErr || !inquiry) {
        return jsonResponse({ error: 'Inquiry not found or access denied.' }, 403);
      }
      const subjectText = escapeHtml(String(inquiry.subject || '').slice(0, 150));

      if (eventType === 'client_inquiry') {
        if (inquiry.client_id !== user.id) {
          return jsonResponse({ error: 'Only the client who submitted this inquiry can send a new-inquiry notification.' }, 403);
        }
        let targetAdminId: string | null = inquiry.admin_id ?? null;
        if (!targetAdminId) {
          const { data: assignment } = await serviceClient
            .from('client_admin_assignments')
            .select('admin_id')
            .eq('client_id', inquiry.client_id)
            .eq('active', true)
            .limit(1)
            .maybeSingle();
          targetAdminId = assignment?.admin_id ?? null;
        }
        if (!targetAdminId) {
          return jsonResponse({ configured: true, delivered: false, emailStatus: 'failed', message: 'No assigned tax administrator was found for this client account.' }, 422);
        }
        const admin = await getProfile(targetAdminId);
        if (!admin?.email || admin.role !== 'admin') return unresolved('Assigned administrator');
        const client = nameOf(callerProfile, 'Your client');
        return outcomeResponse(await deliver(admin.email, {
          subject: 'New client inquiry / Nouvelle demande d\u2019un client',
          en: { title: 'New client inquiry', lines: [`Hello ${nameOf(admin, 'there')},`, `<strong>${client}</strong> sent you a new inquiry: &ldquo;${subjectText}&rdquo;.`], button: 'Open PennyWise Pro' },
          fr: { title: 'Nouvelle demande d&rsquo;un client', lines: [`Bonjour${(admin?.full_name || '').trim() ? ' ' + nameOf(admin, '') : ''},`, `<strong>${client}</strong> vous a envoy&eacute; une nouvelle demande&nbsp;: &laquo;&nbsp;${subjectText}&nbsp;&raquo;.`], button: 'Ouvrir PennyWise Pro' },
        }));
      }

      // inquiry_answered: must be the assigned admin replying to their client
      if (callerProfile.role !== 'admin') {
        return jsonResponse({ error: 'Only an assigned administrator may send inquiry reply notifications.' }, 403);
      }
      const { data: activeAssignment } = await serviceClient
        .from('client_admin_assignments')
        .select('id')
        .eq('admin_id', user.id)
        .eq('client_id', inquiry.client_id)
        .eq('active', true)
        .maybeSingle();
      if (!activeAssignment && inquiry.admin_id !== user.id) {
        return jsonResponse({ error: 'You are not assigned to this client inquiry.' }, 403);
      }
      const client = await getProfile(inquiry.client_id);
      if (!client?.email || client.role !== 'client') return unresolved('Client recipient');
      return outcomeResponse(await deliver(client.email, {
        subject: 'Your tax advisor replied / Votre conseiller fiscal a r\u00e9pondu',
        en: { title: 'Your tax advisor replied', lines: [`Hello ${nameOf(client, 'there')},`, `There&rsquo;s a new reply to your inquiry &ldquo;${subjectText}&rdquo;. Sign in to read it.`], button: 'Read the reply' },
        fr: { title: 'Votre conseiller fiscal a r&eacute;pondu', lines: [`Bonjour${(client?.full_name || '').trim() ? ' ' + nameOf(client, '') : ''},`, `Une nouvelle r&eacute;ponse a &eacute;t&eacute; ajout&eacute;e &agrave; votre demande &laquo;&nbsp;${subjectText}&nbsp;&raquo;. Connectez-vous pour la lire.`], button: 'Lire la r&eacute;ponse' },
      }));
    }

    // =========================================================================
    // 2. appointment_updated (accept ONLY appointmentId; email the other party)
    // =========================================================================
    if (eventType === 'appointment_updated') {
      const appointmentId = rawBody.appointmentId;
      if (!isValidUuid(appointmentId)) {
        return jsonResponse({ error: 'A valid appointmentId is required.' }, 400);
      }
      const { data: appt, error: apptErr } = await userClient
        .from('appointments')
        .select('id, client_id, admin_id, appointment_date, start_time, duration_minutes, status')
        .eq('id', appointmentId.trim())
        .maybeSingle();
      if (apptErr || !appt) {
        return jsonResponse({ error: 'Appointment not found or access denied.' }, 403);
      }
      let recipientId: string;
      if (user.id === appt.client_id) recipientId = appt.admin_id;
      else if (user.id === appt.admin_id) recipientId = appt.client_id;
      else return jsonResponse({ error: 'Only the client or advisor on this appointment can send this notification.' }, 403);

      const recipient = await getProfile(recipientId);
      if (!recipient?.email) return unresolved('Appointment recipient');
      const st = STATUS_TEXT[appt.status] ?? { en: escapeHtml(appt.status), fr: escapeHtml(appt.status) };
      const other = nameOf(callerProfile, recipient.role === 'admin' ? 'Your client' : 'Your tax advisor');
      const requested = appt.status === 'Pending';
      return outcomeResponse(await deliver(recipient.email, {
        subject: requested
          ? 'New appointment request / Nouvelle demande de rendez-vous'
          : `Appointment ${STATUS_TEXT[appt.status]?.en.toLowerCase() ?? 'updated'} / Rendez-vous ${(STATUS_TEXT[appt.status]?.fr ?? 'mis à jour').toLowerCase().replace('&eacute;', 'é')}`,
        en: {
          title: requested ? 'New appointment request' : `Appointment ${st.en.toLowerCase()}`,
          lines: [`Hello ${nameOf(recipient, 'there')},`, requested ? `<strong>${other}</strong> requested an appointment.` : `<strong>${other}</strong> updated your appointment.`],
          button: 'View appointment',
        },
        fr: {
          title: requested ? 'Nouvelle demande de rendez-vous' : `Rendez-vous ${st.fr.toLowerCase()}`,
          lines: [`Bonjour${(recipient?.full_name || '').trim() ? ' ' + nameOf(recipient, '') : ''},`, requested ? `<strong>${other}</strong> a demand&eacute; un rendez-vous.` : `<strong>${other}</strong> a mis &agrave; jour votre rendez-vous.`],
          button: 'Voir le rendez-vous',
        },
        details: [
          { en: `<strong>Status:</strong> ${st.en}`, fr: `<strong>Statut&nbsp;:</strong> ${st.fr}` },
          { en: `<strong>Date:</strong> ${formatApptDate(appt.appointment_date, 'en')}`, fr: `<strong>Date&nbsp;:</strong> ${formatApptDate(appt.appointment_date, 'fr')}` },
          { en: `<strong>Time:</strong> ${formatApptTime(appt.start_time, 'en')} (${appt.duration_minutes} min)`, fr: `<strong>Heure&nbsp;:</strong> ${formatApptTime(appt.start_time, 'fr')} (${appt.duration_minutes}&nbsp;min)` },
        ],
      }));
    }

    // =========================================================================
    // 3. advisor_assigned (superadmin only; accept ONLY clientId; email both)
    // =========================================================================
    if (eventType === 'advisor_assigned') {
      if (callerProfile.role !== 'superadmin') {
        return jsonResponse({ error: 'Only a superadmin may send advisor assignment notifications.' }, 403);
      }
      const clientId = rawBody.clientId;
      if (!isValidUuid(clientId)) {
        return jsonResponse({ error: 'A valid clientId is required.' }, 400);
      }
      const { data: assignment } = await serviceClient
        .from('client_admin_assignments')
        .select('admin_id')
        .eq('client_id', clientId.trim())
        .eq('active', true)
        .limit(1)
        .maybeSingle();
      if (!assignment?.admin_id) {
        return jsonResponse({ configured: true, delivered: false, emailStatus: 'failed', message: 'No active advisor assignment for this client.' }, 422);
      }
      const client = await getProfile(clientId.trim());
      const admin = await getProfile(assignment.admin_id);
      if (!client?.email || client.role !== 'client') return unresolved('Client');
      if (!admin?.email || admin.role !== 'admin') return unresolved('Advisor');

      const toClient = await deliver(client.email, {
        subject: 'Your tax advisor has been assigned / Votre conseiller fiscal a \u00e9t\u00e9 attribu\u00e9',
        en: { title: 'Meet your tax advisor', lines: [`Hello ${nameOf(client, 'there')},`, `<strong>${nameOf(admin, 'A tax advisor')}</strong> is now your PennyWise Pro tax advisor. You can send them questions and book appointments from <em>My Tax Team</em>.`], button: 'Open My Tax Team' },
        fr: { title: 'Votre conseiller fiscal', lines: [`Bonjour${(client?.full_name || '').trim() ? ' ' + nameOf(client, '') : ''},`, `<strong>${nameOf(admin, 'Un conseiller fiscal')}</strong> est maintenant votre conseiller fiscal PennyWise Pro. Vous pouvez lui poser vos questions et prendre rendez-vous dans <em>Mon &eacute;quipe fiscale</em>.`], button: 'Ouvrir Mon &eacute;quipe fiscale' },
      });
      const toAdmin = await deliver(admin.email, {
        subject: 'New client assigned / Nouveau client attribu\u00e9',
        en: { title: 'New client assigned', lines: [`Hello ${nameOf(admin, 'there')},`, `<strong>${nameOf(client, 'A new client')}</strong> has been assigned to you.`], button: 'Open PennyWise Pro' },
        fr: { title: 'Nouveau client attribu&eacute;', lines: [`Bonjour${(admin?.full_name || '').trim() ? ' ' + nameOf(admin, '') : ''},`, `<strong>${nameOf(client, 'Un nouveau client')}</strong> vous a &eacute;t&eacute; attribu&eacute;.`], button: 'Ouvrir PennyWise Pro' },
      });
      const both = [toClient, toAdmin];
      const combined: Outcome = both.some((o) => o.emailStatus === 'failed')
        ? { configured: true, delivered: false, emailStatus: 'failed' }
        : both.every((o) => o.emailStatus === 'not_configured')
          ? { configured: false, delivered: false, emailStatus: 'not_configured' }
          : { configured: true, delivered: both.some((o) => o.delivered), emailStatus: both.some((o) => o.delivered) ? 'sent' : 'skipped' };
      return outcomeResponse(combined);
    }

    // =========================================================================
    // 4. Legacy admin -> assigned client events (kept for existing callers)
    // =========================================================================
    const clientId = rawBody.clientId;
    const summaryLine = typeof rawBody.summaryLine === 'string' ? rawBody.summaryLine.trim().slice(0, 500) : '';
    const appointmentDate = typeof rawBody.appointmentDate === 'string' ? rawBody.appointmentDate.trim() : '';
    const appointmentTime = typeof rawBody.appointmentTime === 'string' ? rawBody.appointmentTime.trim() : '';
    if (!isValidUuid(clientId)) {
      return jsonResponse({ error: 'A valid clientId is required.' }, 400);
    }
    if (callerProfile.role !== 'admin') {
      return jsonResponse({ error: 'Only administrators may send client notification emails.' }, 403);
    }
    const { data: assignment, error: assignmentErr } = await serviceClient
      .from('client_admin_assignments')
      .select('id')
      .eq('admin_id', user.id)
      .eq('client_id', clientId.trim())
      .eq('active', true)
      .maybeSingle();
    if (assignmentErr || !assignment) {
      return jsonResponse({ error: 'You may only send notifications to your own assigned clients.' }, 403);
    }
    const client = await getProfile(clientId.trim());
    if (!client?.email || client.role !== 'client') return unresolved('Assigned client');

    const titles: Record<AdminClientEventType, { en: string; fr: string; subj: string }> = {
      appointment_confirmed: { en: 'Appointment confirmed', fr: 'Rendez-vous confirm&eacute;', subj: 'Appointment confirmed / Rendez-vous confirm\u00e9' },
      appointment_changed: { en: 'Appointment updated', fr: 'Rendez-vous mis &agrave; jour', subj: 'Appointment updated / Rendez-vous mis \u00e0 jour' },
      missing_document_request: { en: 'Document requested', fr: 'Document demand&eacute;', subj: 'Your tax advisor requested a document / Votre conseiller fiscal demande un document' },
    };
    const t = titles[eventType as AdminClientEventType];
    const details: { en: string; fr: string }[] = [];
    if (appointmentDate) {
      const dEn = /^\d{4}-\d{2}-\d{2}$/.test(appointmentDate) ? formatApptDate(appointmentDate, 'en') : escapeHtml(appointmentDate);
      const dFr = /^\d{4}-\d{2}-\d{2}$/.test(appointmentDate) ? formatApptDate(appointmentDate, 'fr') : escapeHtml(appointmentDate);
      details.push({ en: `<strong>Date:</strong> ${dEn}`, fr: `<strong>Date&nbsp;:</strong> ${dFr}` });
    }
    if (appointmentTime) {
      details.push({ en: `<strong>Time:</strong> ${formatApptTime(appointmentTime, 'en')}`, fr: `<strong>Heure&nbsp;:</strong> ${formatApptTime(appointmentTime, 'fr')}` });
    }
    const note = summaryLine ? escapeHtml(summaryLine) : '';
    return outcomeResponse(await deliver(client.email, {
      subject: t.subj,
      en: { title: t.en, lines: [`Hello ${nameOf(client, 'there')},`, ...(note ? [`<em>${note}</em>`] : [])], button: 'Open PennyWise Pro' },
      fr: { title: t.fr, lines: [`Bonjour${(client?.full_name || '').trim() ? ' ' + nameOf(client, '') : ''},`, `Votre conseiller fiscal a mis &agrave; jour votre dossier. Connectez-vous pour voir les d&eacute;tails.`], button: 'Ouvrir PennyWise Pro' },
      details,
    }));
  } catch (err) {
    console.error('[send-notification-email] Unexpected error:', err instanceof Error ? err.message : err);
    return jsonResponse({ configured: true, delivered: false, emailStatus: 'failed', message: 'Unexpected email delivery error.' }, 500);
  }
});

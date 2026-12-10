// Supabase Edge Function: send-notification-email
// Deploy: supabase functions deploy send-notification-email
// Required secrets: RESEND_API_KEY, RESEND_FROM_EMAIL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type AdminClientEventType =
  | 'appointment_confirmed'
  | 'appointment_changed'
  | 'missing_document_request';

type InquiryEventType = 'client_inquiry' | 'inquiry_answered';

type NotificationEventType = AdminClientEventType | InquiryEventType;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function escapeHtmlWithBreaks(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, '<br/>');
}

function sanitizeEmailSubject(value: string, fallback: string): string {
  const cleaned = value.replace(/[\r\n]+/g, ' ').trim().slice(0, 180);
  return cleaned || fallback;
}

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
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
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    const fromEmail = Deno.env.get('RESEND_FROM_EMAIL') || 'PennyWise Pro <onboarding@resend.dev>';

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return jsonResponse(
        {
          configured: false,
          delivered: false,
          emailStatus: 'failed',
          error: 'Supabase environment secrets are incomplete on the Edge Function.',
        },
        500,
      );
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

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
        {
          error: 'Recipient email addresses cannot be supplied by the browser; recipients are resolved server-side.',
        },
        400,
      );
    }

    const eventType = rawBody.eventType as NotificationEventType | 'advisor_assigned' | 'appointment_updated' | undefined;
    const validEvents: string[] = [
      'client_inquiry',
      'inquiry_answered',
      'appointment_confirmed',
      'appointment_changed',
      'missing_document_request',
      'advisor_assigned',
      'appointment_updated',
    ];
    if (!eventType || !validEvents.includes(eventType)) {
      return jsonResponse({ error: 'Invalid or unsupported notification eventType.' }, 400);
    }

    const serviceClient = createClient(supabaseUrl, supabaseServiceRoleKey);

    let recipientEmail = '';
    let emailSubject = '';
    let safeHtml = '';

    // =========================================================================
    // 1. Client Inquiry Events (accept ONLY inquiryId; verify via caller client)
    // =========================================================================
    if (eventType === 'client_inquiry' || eventType === 'inquiry_answered') {
      const inquiryId = rawBody.inquiryId;
      if (!isValidUuid(inquiryId)) {
        return jsonResponse({ error: 'A valid inquiryId is required.' }, 400);
      }

      // Step A: Verify caller can view this inquiry under their own RLS session
      const { data: inquiry, error: inquiryErr } = await userClient
        .from('client_inquiries')
        .select('id, client_id, admin_id, subject, message, status, admin_reply')
        .eq('id', inquiryId.trim())
        .maybeSingle();

      if (inquiryErr || !inquiry) {
        return jsonResponse({ error: 'Inquiry not found or access denied.' }, 403);
      }

      // Step B: Resolve caller role and authorized recipient server-side via service role
      const { data: callerProfile, error: callerProfileErr } = await serviceClient
        .from('profiles')
        .select('id, role, full_name')
        .eq('id', user.id)
        .single();

      if (callerProfileErr || !callerProfile) {
        return jsonResponse({ error: 'Caller profile not found.' }, 403);
      }

      if (eventType === 'client_inquiry') {
        if (inquiry.client_id !== user.id) {
          return jsonResponse(
            { error: 'Only the client who submitted this inquiry can send a new-inquiry notification.' },
            403,
          );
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
          return jsonResponse(
            {
              configured: Boolean(resendApiKey),
              delivered: false,
              emailStatus: 'failed',
              message: 'No assigned tax administrator was found for this client account.',
            },
            422,
          );
        }

        const { data: adminProfile, error: adminErr } = await serviceClient
          .from('profiles')
          .select('id, email, full_name, role')
          .eq('id', targetAdminId)
          .eq('role', 'admin')
          .maybeSingle();

        if (adminErr || !adminProfile?.email) {
          return jsonResponse(
            {
              configured: Boolean(resendApiKey),
              delivered: false,
              emailStatus: 'failed',
              message: 'Assigned administrator email address could not be resolved.',
            },
            422,
          );
        }

        recipientEmail = adminProfile.email;
        const adminDisplayName = escapeHtml(adminProfile.full_name || 'Tax Administrator');
        const clientDisplayName = escapeHtml(callerProfile.full_name || 'Assigned Client');
        const escapedSubject = escapeHtml(String(inquiry.subject || 'Client Inquiry'));
        const escapedMessage = escapeHtmlWithBreaks(String(inquiry.message || ''));

        emailSubject = sanitizeEmailSubject(
          `New Client Inquiry: ${String(inquiry.subject || '')}`,
          'New Client Inquiry — PennyWise Pro',
        );

        // Security policy: All user text HTML-escaped; never include financial figures
        safeHtml = `
          <div style="font-family: Arial, sans-serif; color: #1e2421; max-width: 560px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #173d35; margin-bottom: 12px;">New Client Inquiry</h2>
            <p>Hello ${adminDisplayName},</p>
            <p>Your assigned client <strong>${clientDisplayName}</strong> sent a new inquiry through PennyWise Pro.</p>
            <div style="background: #f7f5ef; border: 1px solid #e5e1d8; padding: 14px; border-radius: 8px; margin: 16px 0;">
              <p style="margin: 0 0 8px 0;"><strong>Subject:</strong> ${escapedSubject}</p>
              <p style="margin: 0; line-height: 1.5;">${escapedMessage}</p>
            </div>
            <p style="font-size: 13px; color: #56615c; margin-top: 20px;">
              Sign in to your PennyWise Pro Administrator Portal to reply. For client privacy, ledger balances and financial figures are never included in emails.
            </p>
          </div>
        `;
      } else {
        // inquiry_answered: must be assigned admin replying to their client
        if (callerProfile.role !== 'admin') {
          return jsonResponse(
            { error: 'Only an assigned administrator may send inquiry reply notifications.' },
            403,
          );
        }

        const { data: activeAssignment } = await serviceClient
          .from('client_admin_assignments')
          .select('id')
          .eq('admin_id', user.id)
          .eq('client_id', inquiry.client_id)
          .eq('active', true)
          .maybeSingle();

        if (!activeAssignment && inquiry.admin_id !== user.id) {
          return jsonResponse(
            { error: 'You are not assigned to this client inquiry.' },
            403,
          );
        }

        const { data: clientProfile, error: clientErr } = await serviceClient
          .from('profiles')
          .select('id, email, full_name, role')
          .eq('id', inquiry.client_id)
          .eq('role', 'client')
          .maybeSingle();

        if (clientErr || !clientProfile?.email) {
          return jsonResponse(
            {
              configured: Boolean(resendApiKey),
              delivered: false,
              emailStatus: 'failed',
              message: 'Client recipient email address could not be resolved.',
            },
            422,
          );
        }

        recipientEmail = clientProfile.email;
        const clientDisplayName = escapeHtml(clientProfile.full_name || 'Client');
        const adminDisplayName = escapeHtml(callerProfile.full_name || 'Your Tax Team');
        const escapedSubject = escapeHtml(String(inquiry.subject || 'Your Inquiry'));
        const replyText = typeof inquiry.admin_reply === 'string' ? inquiry.admin_reply.trim() : '';
        const escapedReply = replyText
          ? escapeHtmlWithBreaks(replyText)
          : 'Your inquiry status has been updated in your PennyWise Pro portal.';

        emailSubject = sanitizeEmailSubject(
          `Reply from Your Tax Team: ${String(inquiry.subject || '')}`,
          'Reply from Your Tax Team — PennyWise Pro',
        );

        // Security policy: All user text HTML-escaped; never include financial figures
        safeHtml = `
          <div style="font-family: Arial, sans-serif; color: #1e2421; max-width: 560px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #173d35; margin-bottom: 12px;">Your Tax Team Replied</h2>
            <p>Hello ${clientDisplayName},</p>
            <p><strong>${adminDisplayName}</strong> responded to your inquiry on PennyWise Pro.</p>
            <div style="background: #f7f5ef; border: 1px solid #e5e1d8; padding: 14px; border-radius: 8px; margin: 16px 0;">
              <p style="margin: 0 0 8px 0;"><strong>Subject:</strong> ${escapedSubject}</p>
              <p style="margin: 0; line-height: 1.5;">${escapedReply}</p>
            </div>
            <p style="font-size: 13px; color: #56615c; margin-top: 20px;">
              For your privacy, financial amounts and sensitive tax records are never included in emails. Please sign in to PennyWise Pro to view the full conversation.
            </p>
          </div>
        `;
      }
    } else if (eventType === 'advisor_assigned') {
      const clientId = rawBody.clientId;
      if (!isValidUuid(clientId)) {
        return jsonResponse({ error: 'A valid clientId is required for advisor assignment.' }, 400);
      }

      const { data: callerProfile, error: callerErr } = await serviceClient
        .from('profiles')
        .select('id, role')
        .eq('id', user.id)
        .single();

      if (callerErr || !callerProfile || (callerProfile.role !== 'admin' && callerProfile.role !== 'superadmin')) {
        return jsonResponse({ error: 'Only administrators or superadmins may assign advisors.' }, 403);
      }

      const { data: clientProfile, error: clientErr } = await serviceClient
        .from('profiles')
        .select('id, email, full_name, assigned_admin_id')
        .eq('id', clientId.trim())
        .eq('role', 'client')
        .maybeSingle();

      if (clientErr || !clientProfile?.email) {
        return jsonResponse(
          { configured: Boolean(resendApiKey), delivered: false, emailStatus: 'failed', message: 'Client not found.' },
          422,
        );
      }

      recipientEmail = clientProfile.email;
      let adminName = 'Your Tax Advisor';
      if (clientProfile.assigned_admin_id) {
        const { data: adminProf } = await serviceClient
          .from('profiles')
          .select('full_name, email')
          .eq('id', clientProfile.assigned_admin_id)
          .maybeSingle();
        if (adminProf) {
          adminName = adminProf.full_name || adminProf.email;
        }
      }

      emailSubject = 'Tax Advisor Assigned — PennyWise Pro';
      const escapedClientName = escapeHtml(clientProfile.full_name || 'Client');
      const escapedAdminName = escapeHtml(adminName);

      safeHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e2421; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #173d35; margin-bottom: 12px;">Tax Advisor Assigned</h2>
          <p>Hello ${escapedClientName},</p>
          <p>A tax advisor (<strong>${escapedAdminName}</strong>) has been assigned to your PennyWise Pro account to help guide your Canadian tax filings.</p>
          <p style="font-size: 13px; color: #56615c; margin-top: 20px;">
            Sign in to PennyWise Pro to view messages, book appointments, and upload documents.
          </p>
        </div>
      `;
    } else if (eventType === 'appointment_updated') {
      const appointmentId = rawBody.appointmentId;
      if (!isValidUuid(appointmentId)) {
        return jsonResponse({ error: 'A valid appointmentId is required.' }, 400);
      }

      const { data: apt, error: aptErr } = await serviceClient
        .from('appointments')
        .select('id, client_id, admin_id, appointment_date, start_time, status, reason')
        .eq('id', appointmentId.trim())
        .maybeSingle();

      if (aptErr || !apt) {
        return jsonResponse({ error: 'Appointment not found.' }, 404);
      }

      const { data: clientProfile, error: clientErr } = await serviceClient
        .from('profiles')
        .select('id, email, full_name')
        .eq('id', apt.client_id)
        .maybeSingle();

      if (clientErr || !clientProfile?.email) {
        return jsonResponse(
          { configured: Boolean(resendApiKey), delivered: false, emailStatus: 'failed', message: 'Client email not found.' },
          422,
        );
      }

      recipientEmail = clientProfile.email;
      emailSubject = `Appointment Update — ${apt.appointment_date} at ${apt.start_time} (${apt.status})`;
      const escapedClientName = escapeHtml(clientProfile.full_name || 'Client');
      const escapedDate = escapeHtml(apt.appointment_date);
      const escapedTime = escapeHtml(apt.start_time);
      const escapedStatus = escapeHtml(apt.status);
      const escapedReason = escapeHtml(apt.reason || 'Consultation');

      safeHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e2421; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #173d35; margin-bottom: 12px;">Appointment Update</h2>
          <p>Hello ${escapedClientName},</p>
          <p>Your appointment status has been updated to <strong>${escapedStatus}</strong>.</p>
          <div style="background: #f7f5ef; border: 1px solid #e5e1d8; padding: 14px; border-radius: 8px; margin: 16px 0;">
            <p style="margin: 0 0 6px 0;"><strong>Date:</strong> ${escapedDate}</p>
            <p style="margin: 0 0 6px 0;"><strong>Time:</strong> ${escapedTime}</p>
            <p style="margin: 0;"><strong>Reason:</strong> ${escapedReason}</p>
          </div>
          <p style="font-size: 13px; color: #56615c; margin-top: 20px;">
            Sign in to PennyWise Pro to view your appointments and tax team messages.
          </p>
        </div>
      `;
    } else {
      // =======================================================================
      // 2. Existing Admin Notification Events (Hardened: Admin + Assigned Client)
      // =======================================================================
      const clientId = rawBody.clientId;
      const subject = typeof rawBody.subject === 'string' ? rawBody.subject.trim() : '';
      const summaryLine = typeof rawBody.summaryLine === 'string' ? rawBody.summaryLine.trim() : '';
      const appointmentDate =
        typeof rawBody.appointmentDate === 'string' ? rawBody.appointmentDate.trim() : '';
      const appointmentTime =
        typeof rawBody.appointmentTime === 'string' ? rawBody.appointmentTime.trim() : '';

      if (!isValidUuid(clientId) || !subject || !summaryLine) {
        return jsonResponse(
          { error: 'clientId, eventType, subject, and summaryLine are required.' },
          400,
        );
      }

      // Only callers with role = 'admin' may send these events
      const { data: callerProfile, error: callerErr } = await serviceClient
        .from('profiles')
        .select('id, role')
        .eq('id', user.id)
        .single();

      if (callerErr || !callerProfile || callerProfile.role !== 'admin') {
        return jsonResponse(
          { error: 'Only administrators may send client notification emails.' },
          403,
        );
      }

      // Verify active assignment between this admin and the target client
      const { data: assignment, error: assignmentErr } = await serviceClient
        .from('client_admin_assignments')
        .select('id')
        .eq('admin_id', user.id)
        .eq('client_id', clientId.trim())
        .eq('active', true)
        .maybeSingle();

      if (assignmentErr || !assignment) {
        return jsonResponse(
          { error: 'You may only send notifications to your own assigned clients.' },
          403,
        );
      }

      // Look up recipient email server-side by clientId
      const { data: clientProfile, error: clientErr } = await serviceClient
        .from('profiles')
        .select('id, email, full_name, role')
        .eq('id', clientId.trim())
        .eq('role', 'client')
        .maybeSingle();

      if (clientErr || !clientProfile?.email) {
        return jsonResponse(
          {
            configured: Boolean(resendApiKey),
            delivered: false,
            emailStatus: 'failed',
            message: 'Assigned client email address could not be resolved.',
          },
          422,
        );
      }

      recipientEmail = clientProfile.email;
      emailSubject = sanitizeEmailSubject(subject, 'PennyWise Pro Portal Notification');

      const escapedName = escapeHtml(clientProfile.full_name || 'Client');
      const escapedSummary = escapeHtmlWithBreaks(summaryLine);
      const escapedDate = escapeHtml(appointmentDate);
      const escapedTime = escapeHtml(appointmentTime);

      // Security policy: Never include confidential financial figures, SINs, or tax return amounts in email bodies
      safeHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e2421; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #173d35; margin-bottom: 12px;">PennyWise Pro Portal Notification</h2>
          <p>Hello ${escapedName},</p>
          <p>${escapedSummary}</p>
          ${
            escapedDate && escapedTime
              ? `<p style="background: #f7f5ef; border: 1px solid #e5e1d8; padding: 12px; border-radius: 6px;">
                  <strong>Scheduled Date:</strong> ${escapedDate}<br/>
                  <strong>Time:</strong> ${escapedTime}
                </p>`
              : ''
          }
          <p style="font-size: 13px; color: #56615c; margin-top: 20px;">
            For your privacy, financial amounts and sensitive tax records are never included in emails. Please sign in to your PennyWise Pro portal to view full details.
          </p>
        </div>
      `;
    }

    // Honest integration check — never pretend an email was delivered if Resend is not configured
    if (!resendApiKey) {
      return jsonResponse(
        {
          configured: false,
          delivered: false,
          emailStatus: 'not_configured',
          message:
            'Resend email delivery is not configured. Set RESEND_API_KEY in Supabase Edge Function secrets to send live notifications.',
        },
        200,
      );
    }

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipientEmail],
        subject: emailSubject,
        html: safeHtml,
      }),
    });

    if (!resendRes.ok) {
      const errorText = await resendRes.text();
      console.error('[send-notification-email] Resend API rejected request:', errorText);
      return jsonResponse(
        {
          configured: true,
          delivered: false,
          emailStatus: 'failed',
          message: 'Email provider rejected the delivery request. Please try again later.',
        },
        502,
      );
    }

    const resendData = await resendRes.json();
    return jsonResponse({
      configured: true,
      delivered: true,
      emailStatus: 'sent',
      emailId: resendData.id,
      message: 'Notification email sent via Resend.',
    });
  } catch (err) {
    console.error('[send-notification-email] Unexpected error:', err);
    return jsonResponse(
      {
        configured: true,
        delivered: false,
        emailStatus: 'failed',
        message: 'Unexpected email delivery error.',
      },
      500,
    );
  }
});
